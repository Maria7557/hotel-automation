import { createHash } from "node:crypto";
import type { ClientDeletionPreview, ClientDeletionQuery, ClientFilters, ClientFilterOptions, ClientListGroup, MealPlan, RoomNameTranslations } from "@hotel/contracts";
import postgres, { type Sql, type TransactionSql } from "postgres";
import { AppError, errors } from "../lib/errors.js";
import { clientIdentity, clientMatch, ensureClientIdentity, type ClientInput } from "../services/client-identity.js";
import { PAYMENT_LINK_KIND } from "./types.js";

type Connection = Sql | TransactionSql;
type Row = Record<string, any>;
export type ClientProfile = {
  id: string; name: string; email: string | null; phone: string | null; locale: string;
  requestPhone?: string;
  notes: string; source: "manual" | "inquiry"; firstInquiryAt: string | null;
  acceptedProposal: boolean;
  lastInquiryAt: string | null; createdAt: string; requestCount: number;
};
export interface ClientRepository {
  find(userId: string, clientId: string): Promise<ClientProfile>;
  list(userId: string, search: string, cursor?: string, filters?: ClientFilters, group?: ClientListGroup): Promise<{ clients: ClientProfile[]; nextCursor: string | null }>;
  previewDeletion(userId: string, query: ClientDeletionQuery): Promise<ClientDeletionPreview>;
  deleteMatches(userId: string, query: ClientDeletionQuery, revision: string): Promise<{ deleted: number }>;
  filterOptions(userId: string): Promise<ClientFilterOptions>;
  create(userId: string, input: ClientInput): Promise<{ client: ClientProfile; created: boolean }>;
  statuses(userId: string, ids: string[]): Promise<Array<{ inquiryId: string; inContacts: boolean; clientId: string | null }>>;
  addFromInquiry(userId: string, inquiryId: string): Promise<{ client: ClientProfile; created: boolean }>;
  changeMembership(userId: string, clientId: string, action: "add" | "remove"): Promise<void>;
  history(userId: string, clientId: string, cursor?: string): Promise<{ requests: Array<{ id: string; mealPlan: MealPlan | null; checkIn: string; checkOut: string; createdAt: string }>; nextCursor: string | null }>;
}

export function createClientConnection(url: string, max = 2) {
  return postgres(url, {
    max, idle_timeout: 20, connect_timeout: 2, prepare: false,
    connection: { application_name: "hotel-contacts", statement_timeout: 1500, lock_timeout: 100, idle_in_transaction_session_timeout: 3000 },
  });
}

function profile(row: Row): ClientProfile {
  const iso = (value: any) => value ? new Date(value).toISOString() : null;
  return {
    id: row.id, name: row.name, email: row.email, phone: row.phone, locale: row.locale,
    notes: row.notes, source: row.source, acceptedProposal: Boolean(row.accepted_proposal), firstInquiryAt: iso(row.first_inquiry_at),
    lastInquiryAt: iso(row.last_inquiry_at), createdAt: iso(row.created_at)!, requestCount: Number(row.request_count ?? 0),
  };
}

export class PostgresClientRepository implements ClientRepository {
  constructor(readonly db: Sql) {}

  async find(userId: string, clientId: string) {
    const hotelId = await this.hotel(userId);
    const [row] = await this.db`select c.*,
      (select count(*) from client_request_sync s where s.hotel_id = c.hotel_id and s.client_id = c.id) as request_count,
      case when c.phone is null then (
        select submitted.phone from client_request_sync s
        join inquiries i on i.id = s.inquiry_id and i.hotel_id = s.hotel_id
        cross join lateral (select coalesce(i.guest_phone, i.source #>> '{enquiryDetails,phoneWithoutCountryCode}') as phone) submitted
        where s.hotel_id = c.hotel_id and s.client_id = c.id and submitted.phone is not null
        order by i.created_at desc, i.id desc limit 1
      ) end as request_phone
      from clients c where c.hotel_id = ${hotelId} and c.id = ${clientId}`;
    if (!row) throw new AppError(404, "CLIENT_NOT_FOUND", "Client was not found.");
    return { ...profile(row), ...(typeof row.request_phone === "string" ? { requestPhone: row.request_phone } : {}) };
  }

  private async hotel(userId: string, db: Connection = this.db): Promise<string> {
    const [row] = await db`select h.id from hotels h join hotel_members m on m.hotel_id = h.id where m.user_id = ${userId} and h.deleted_at is null limit 1`;
    if (!row) throw errors.hotelNotFound();
    return row.id;
  }

  async filterOptions(userId: string): Promise<ClientFilterOptions> {
    const hotelId = await this.hotel(userId);
    const rooms = await this.db`select id, name, name_translations, deleted_at is not null or not active as archived from rooms where hotel_id = ${hotelId} order by name, id`;
    const locales = await this.db`select distinct locale from clients where hotel_id = ${hotelId} order by locale`;
    return {
      rooms: rooms.map((row) => {
        const translations = row.name_translations as RoomNameTranslations;
        return { id: row.id as string, name: row.name as string, archived: Boolean(row.archived),
          ...(Object.keys(translations).length ? { nameTranslations: translations } : {}) };
      }),
      locales: locales.map((row) => row.locale as string),
    };
  }

  async list(userId: string, search: string, cursor?: string, filters: ClientFilters = {}, group: ClientListGroup = "clients") {
    const hotelId = await this.hotel(userId);
    const rows = await this.db`
      select c.*,
        (select count(*) from client_request_sync s where s.hotel_id = c.hotel_id and s.client_id = c.id) as request_count
      ${this.matchingClients(hotelId, search, filters, group)}
      and (${!cursor} or (c.created_at, c.id) < (select created_at, id from clients where hotel_id = ${hotelId} and id = ${cursor ?? null}::uuid))
      order by c.created_at desc, c.id desc limit 51`;
    return { clients: rows.slice(0, 50).map(profile), nextCursor: rows.length > 50 ? rows[49]!.id as string : null };
  }

  private matchingClients(hotelId: string, search: string, filters: ClientFilters, group: ClientListGroup) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    const stayFilters = [filters.stayFrom, filters.stayTo, filters.minGuests, filters.maxGuests,
      filters.minAdults, filters.maxAdults, filters.minChildren, filters.maxChildren,
      filters.minNights, filters.maxNights, filters.roomId, filters.mealPlan, filters.status];
    const hasStayFilters = stayFilters.some((value) => value !== undefined);
    // One EXISTS keeps every reservation condition on the same stay and avoids duplicate contacts.
    const reservationCondition = hasStayFilters ? this.db`exists (
      select 1 from client_request_sync s
      join inquiries i on i.id = s.inquiry_id and i.hotel_id = s.hotel_id
      ${filters.roomId || filters.status ? this.db`left join lateral (
        select o.* from offer_versions o where o.inquiry_id = i.id and o.hotel_id = i.hotel_id order by o.version desc limit 1
      ) o on true` : this.db``}
      where s.hotel_id = c.hotel_id and s.client_id = c.id
      ${filters.stayFrom !== undefined ? this.db`and i.check_out > ${filters.stayFrom}::date` : this.db``}
      ${filters.stayTo !== undefined ? this.db`and i.check_in <= ${filters.stayTo}::date` : this.db``}
      ${filters.minGuests !== undefined || filters.maxGuests !== undefined || filters.minAdults !== undefined || filters.maxAdults !== undefined || filters.minChildren !== undefined || filters.maxChildren !== undefined ? this.db`and exists (
        select 1 from (
          select coalesce(sum((occupancy->>'adults')::int), 0) as adults,
            coalesce(sum(jsonb_array_length(coalesce(occupancy->'childrenAges', '[]'::jsonb))), 0) as children
          from jsonb_array_elements(i.occupancies) occupancy
        ) guests where true
        ${filters.minGuests !== undefined ? this.db`and guests.adults + guests.children >= ${filters.minGuests}` : this.db``}
        ${filters.maxGuests !== undefined ? this.db`and guests.adults + guests.children <= ${filters.maxGuests}` : this.db``}
        ${filters.minAdults !== undefined ? this.db`and guests.adults >= ${filters.minAdults}` : this.db``}
        ${filters.maxAdults !== undefined ? this.db`and guests.adults <= ${filters.maxAdults}` : this.db``}
        ${filters.minChildren !== undefined ? this.db`and guests.children >= ${filters.minChildren}` : this.db``}
        ${filters.maxChildren !== undefined ? this.db`and guests.children <= ${filters.maxChildren}` : this.db``}
      )` : this.db``}
      ${filters.minNights !== undefined ? this.db`and i.check_out - i.check_in >= ${filters.minNights}` : this.db``}
      ${filters.maxNights !== undefined ? this.db`and i.check_out - i.check_in <= ${filters.maxNights}` : this.db``}
      ${filters.mealPlan ? this.db`and i.meal_plan = ${filters.mealPlan}` : this.db``}
      ${filters.roomId ? this.db`and (o.snapshot->'options'->coalesce(o.selected_option_index, 0)->>'roomId') = ${filters.roomId}` : this.db``}
      ${filters.status ? this.db`and (case
        when i.booking_cancelled_at is not null then 'cancelled'
        when i.booking_finalised_at is not null then 'booked'
        when i.closed_at is not null or exists (select 1 from deliveries d
          where d.inquiry_id = i.id and d.hotel_id = i.hotel_id and d.kind = ${PAYMENT_LINK_KIND}
          and (d.state in ('provider_accepted', 'delivered') or d.payload #>> '{sentMessages,0,sentAt}' is not null)) then 'completed'
        when o.accepted_at is not null then 'payment'
        when i.attention_reason is not null then 'attention'
        when o.state in ('expired', 'revoked') or o.expires_at <= now() then 'attention'
        when o.id is not null and exists (select 1 from deliveries d where d.hotel_id = i.hotel_id and d.inquiry_id = i.id and d.offer_version_id = o.id and d.state in ('provider_accepted', 'delivered')) then 'waiting'
        else 'new' end) = ${filters.status}` : this.db``}
    )` : this.db`true`;
    return this.db`from clients c where c.hotel_id = ${hotelId}
      ${group === "clients" ? this.db`and (c.source = 'manual' or c.accepted_proposal)`
        : this.db`and c.source = 'inquiry' and not c.hidden_from_enquiries and not c.accepted_proposal`}
      and (${!search} or c.name ilike ${pattern} or c.email ilike ${pattern} or c.phone ilike ${pattern})
      ${filters.source ? this.db`and c.source = ${filters.source}` : this.db``}
      ${filters.locale ? this.db`and c.locale = ${filters.locale}` : this.db``}
      ${filters.contact === "email" || filters.contact === "both" ? this.db`and nullif(btrim(c.email), '') is not null` : this.db``}
      ${filters.contact === "phone" || filters.contact === "both" ? this.db`and nullif(btrim(c.phone), '') is not null` : this.db``}
      ${filters.notes ? this.db`and (nullif(btrim(c.notes), '') is not null) = ${filters.notes === "with"}` : this.db``}
      ${filters.addedFrom ? this.db`and c.created_at >= ${filters.addedFrom}::date::timestamp at time zone 'UTC'` : this.db``}
      ${filters.addedTo ? this.db`and c.created_at < (${filters.addedTo}::date + 1)::timestamp at time zone 'UTC'` : this.db``}
      ${filters.reservations ? this.db`and exists (select 1 from client_request_sync s where s.hotel_id = c.hotel_id and s.client_id = c.id) = ${filters.reservations === "with"}` : this.db``}
      and ${reservationCondition}`;
  }

  private async deletionPlan(db: Connection, hotelId: string, { search, group = "clients", ...filters }: ClientDeletionQuery, lock = false) {
    const rows = await db`select c.id ${this.matchingClients(hotelId, search, filters, group)}
      order by c.id ${lock ? db`for update of c` : db``}`;
    const ids = rows.map(({ id }) => id as string);
    const preview = { count: ids.length, revision: createHash("sha256").update(JSON.stringify([hotelId, ids])).digest("hex") };
    return { ids, preview };
  }

  async previewDeletion(userId: string, query: ClientDeletionQuery) {
    const hotelId = await this.hotel(userId);
    return (await this.deletionPlan(this.db, hotelId, query)).preview;
  }

  async deleteMatches(userId: string, query: ClientDeletionQuery, revision: string) {
    return this.db.begin("isolation level repeatable read", async (tx) => {
      const hotelId = await this.hotel(userId, tx);
      const { ids, preview } = await this.deletionPlan(tx, hotelId, query, true);
      if (revision !== preview.revision) {
        throw new AppError(409, "CLIENT_DELETION_CHANGED", "Matching contacts changed. Review the matches again.");
      }
      if (!ids.length) return { deleted: 0 };
      // A completed sync without a contact suppresses automatic recreation from the same request.
      await tx`update client_request_sync set client_id = null, acceptance_synced = true,
        last_error = null, updated_at = now()
        where hotel_id = ${hotelId} and client_id = any(${ids}::uuid[])`;
      const deleted = await tx`delete from clients where hotel_id = ${hotelId} and id = any(${ids}::uuid[])`;
      return { deleted: deleted.count };
    });
  }

  async create(userId: string, input: ClientInput) {
    const hotelId = await this.hotel(userId);
    return this.retryUnique(() => this.db.begin(async (tx) => this.upsert(tx, hotelId, input, null)));
  }

  async changeMembership(userId: string, clientId: string, action: "add" | "remove") {
    const hotelId = await this.hotel(userId);
    const [changed] = await this.db`update clients c set
      source = ${action === "add" ? this.db`'manual'` : this.db`c.source`},
      hidden_from_enquiries = ${action === "remove"}, updated_at = now()
      where c.hotel_id = ${hotelId} and c.id = ${clientId}
      ${action === "remove" ? this.db`and c.source = 'inquiry' and not c.accepted_proposal` : this.db``}
      returning c.id`;
    if (changed) return;
    const [existing] = await this.db`select id from clients where hotel_id = ${hotelId} and id = ${clientId}`;
    if (!existing) throw new AppError(404, "CLIENT_NOT_FOUND", "Client was not found.");
    throw new AppError(409, "CLIENT_ALREADY_IN_LIST", "This client is already in your contacts.");
  }

  // Both user actions and the worker use the same atomic, idempotent linking operation.
  async addFromInquiry(userId: string, inquiryId: string) {
    return this.syncInquiry(await this.hotel(userId), inquiryId, true);
  }

  async syncInquiry(hotelId: string, inquiryId: string, manual: true): Promise<{ client: ClientProfile; created: boolean }>;
  async syncInquiry(hotelId: string, inquiryId: string): Promise<{ client: ClientProfile; created: boolean } | null>;
  async syncInquiry(hotelId: string, inquiryId: string, manual = false) {
    const result = await this.retryUnique(() => this.db.begin(async (tx) => {
      const [request] = await tx`select i.*, exists (
        select 1 from offer_versions o where o.hotel_id = i.hotel_id and o.inquiry_id = i.id and o.accepted_at is not null
      ) as accepted_proposal from inquiries i where i.hotel_id = ${hotelId} and i.id = ${inquiryId}`;
      if (!request) throw new AppError(404, "INQUIRY_NOT_FOUND", "Request was not found.");
      const accepted = Boolean(request.accepted_proposal);
      const [linked] = await tx`select c.*, s.acceptance_synced from client_request_sync s
        join clients c on c.id = s.client_id and c.hotel_id = s.hotel_id where s.inquiry_id = ${inquiryId} and s.hotel_id = ${hotelId} for update of c`;
      if (linked && !manual && (!accepted || linked.acceptance_synced)) return { client: profile(linked), created: false };
      if (!linked && !manual) {
        const [deleted] = await tx`select 1 from client_request_sync where inquiry_id = ${inquiryId}
          and hotel_id = ${hotelId} and client_id is null and acceptance_synced`;
        if (deleted) return null;
      }
      const contact = linked ? { client: profile(linked), created: false } : await this.upsert(tx, hotelId, {
        name: request.guest_name, email: request.guest_email, phone: request.guest_phone, locale: request.locale, notes: "",
      }, request.created_at, manual);
      const [saved] = manual || accepted ? await tx`update clients set
        source = case when ${manual} then 'manual' else source end,
        hidden_from_enquiries = hidden_from_enquiries and not ${manual},
        accepted_proposal = accepted_proposal or ${accepted}, updated_at = now()
        where id = ${contact.client.id} and hotel_id = ${hotelId} returning *` : [];
      await tx`insert into client_request_sync (inquiry_id, hotel_id, client_id, acceptance_synced)
        values (${inquiryId}, ${hotelId}, ${contact.client.id}, ${accepted})
        on conflict (inquiry_id) do update set client_id = excluded.client_id,
          acceptance_synced = excluded.acceptance_synced or
            (client_request_sync.client_id is not null and client_request_sync.acceptance_synced),
          last_error = null, next_attempt_at = now(), updated_at = now()`;
      return saved ? { ...contact, client: profile(saved) } : contact;
    }));
    // A separate, tiny acknowledgement. Never hold a request lock during contact work.
    // If a core action holds the row, skip it; the next pass acknowledges the existing link.
    await this.db`update inquiries set client_sync_pending = false where id in
      (select id from inquiries where id = ${inquiryId} and hotel_id = ${hotelId} and client_sync_pending = true for update skip locked)`
      .catch(() => undefined);
    return result;
  }

  private async upsert(tx: Connection, hotelId: string, input: ClientInput, inquiryAt: Date | null, manual = inquiryAt === null) {
    const identity = ensureClientIdentity(input);
    const matches = await tx`select * from clients where hotel_id = ${hotelId} and
      (normalized_email = ${identity.normalizedEmail} or normalized_phone = ${identity.normalizedPhone}) for update`;
    const match = clientMatch(matches.map((row) => ({ ...row, id: row.id as string, normalizedEmail: row.normalized_email as string | null, normalizedPhone: row.normalized_phone as string | null })), identity);
    if (match) {
      const [row] = await tx`update clients set
        source = case when ${manual} then 'manual' else source end,
        hidden_from_enquiries = hidden_from_enquiries and not ${manual},
        email = coalesce(email, ${input.email}),
        phone = case when normalized_phone is null and ${identity.normalizedPhone}::text is not null then ${input.phone} else coalesce(phone, ${input.phone}) end,
        normalized_email = coalesce(normalized_email, ${identity.normalizedEmail}),
        normalized_phone = coalesce(normalized_phone, ${identity.normalizedPhone}),
        first_inquiry_at = case when ${inquiryAt}::timestamptz is null then first_inquiry_at else least(first_inquiry_at, ${inquiryAt}::timestamptz) end,
        last_inquiry_at = case when ${inquiryAt}::timestamptz is null then last_inquiry_at else greatest(last_inquiry_at, ${inquiryAt}::timestamptz) end,
        updated_at = now() where id = ${match.id} and hotel_id = ${hotelId} returning *`;
      return { client: profile(row!), created: false };
    }
    const [row] = await tx`insert into clients (hotel_id, name, email, phone, normalized_email, normalized_phone, locale, notes, source, first_inquiry_at, last_inquiry_at)
      values (${hotelId}, ${input.name}, ${input.email}, ${input.phone}, ${identity.normalizedEmail}, ${identity.normalizedPhone}, ${input.locale}, ${input.notes}, ${manual ? "manual" : "inquiry"}, ${inquiryAt}, ${inquiryAt}) returning *`;
    return { client: profile(row!), created: true };
  }

  private async retryUnique<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === "23505") return operation();
      throw error;
    }
  }

  async statuses(userId: string, ids: string[]) {
    const hotelId = await this.hotel(userId);
    const requests = await this.db`select i.id, i.guest_email, i.guest_phone,
        case when c.source = 'manual' or c.accepted_proposal then c.id end as client_id
      from inquiries i
      left join client_request_sync s on s.inquiry_id = i.id and s.hotel_id = i.hotel_id
      left join clients c on c.id = s.client_id and c.hotel_id = s.hotel_id
      where i.hotel_id = ${hotelId} and i.id in ${this.db(ids)}`;
    // Recognise eligible contacts even before the worker links the current request.
    const identities = requests.map((r) => clientIdentity({ email: r.guest_email, phone: r.guest_phone }));
    const emails = identities.flatMap((i) => i.normalizedEmail ? [i.normalizedEmail] : []);
    const phones = identities.flatMap((i) => i.normalizedPhone ? [i.normalizedPhone] : []);
    const matches = emails.length || phones.length ? await this.db`select id, normalized_email, normalized_phone,
      (c.source = 'manual' or c.accepted_proposal) as in_contacts from clients c where hotel_id = ${hotelId}
      and (normalized_email = any(${emails}::text[]) or normalized_phone = any(${phones}::text[]))` : [];
    return requests.map((request, index) => {
      const identity = identities[index]!;
      const candidates = matches.filter((c) => (identity.normalizedEmail && c.normalized_email === identity.normalizedEmail) || (identity.normalizedPhone && c.normalized_phone === identity.normalizedPhone));
      let clientId = request.client_id as string | null;
      try {
        const match = clientMatch(candidates.map((c) => ({ id: c.id as string, normalizedEmail: c.normalized_email, normalizedPhone: c.normalized_phone, inContacts: Boolean(c.in_contacts) })), identity);
        if (match?.inContacts) clientId ??= match.id;
      } catch { /* Conflicting identities are not silently merged. */ }
      return { inquiryId: request.id as string, inContacts: Boolean(clientId), clientId };
    });
  }

  async history(userId: string, clientId: string, cursor?: string) {
    const hotelId = await this.hotel(userId);
    const [contact] = await this.db`select id from clients where hotel_id = ${hotelId} and id = ${clientId}`;
    if (!contact) throw new AppError(404, "CLIENT_NOT_FOUND", "Client was not found.");
    const rows = await this.db`select i.id, i.meal_plan, i.check_in::text, i.check_out::text, i.created_at from client_request_sync s
      join inquiries i on i.id = s.inquiry_id and i.hotel_id = s.hotel_id
      where s.hotel_id = ${hotelId} and s.client_id = ${clientId}
      and (${!cursor} or (i.created_at, i.id) < (select created_at, id from inquiries where hotel_id = ${hotelId} and id = ${cursor ?? null}::uuid))
      order by i.created_at desc, i.id desc limit 26`;
    return { requests: rows.slice(0, 25).map((r) => ({ id: r.id as string, mealPlan: r.meal_plan as MealPlan | null, checkIn: r.check_in as string, checkOut: r.check_out as string, createdAt: new Date(r.created_at).toISOString() })), nextCursor: rows.length > 25 ? rows[24]!.id as string : null };
  }

  async nextHotel(now: Date): Promise<string | null> {
    const [row] = await this.db`select h.id from hotels h left join client_worker_hotels w on w.hotel_id = h.id
      where h.deleted_at is null and exists (${this.dueInquiries(this.db`h.id`, now)})
      order by w.last_run_at asc nulls first, h.id limit 1`;
    if (!row) return null;
    await this.db`insert into client_worker_hotels (hotel_id, last_run_at) values (${row.id}, ${now}) on conflict (hotel_id) do update set last_run_at = excluded.last_run_at`;
    return row.id;
  }

  async pending(hotelId: string, now: Date, limit: number): Promise<string[]> {
    const rows = await this.db`select id from (${this.dueInquiries(this.db`${hotelId}::uuid`, now)}) due
      group by id, created_at order by bool_or(acceptance) desc, created_at, id limit ${limit}`;
    return rows.map((r) => r.id as string);
  }

  // The acceptance branch picks up historical offers and any acceptance that raced with intake sync.
  private dueInquiries(hotel: ReturnType<Sql>, now: Date) {
    return this.db`select i.id, i.created_at, false as acceptance from inquiries i left join client_request_sync s on s.inquiry_id = i.id
      where i.hotel_id = ${hotel} and i.client_sync_pending = true and (s.last_error is null or s.next_attempt_at <= ${now})
      union all
      select i.id, i.created_at, true as acceptance from offer_versions o join inquiries i on i.id = o.inquiry_id and i.hotel_id = o.hotel_id
      left join client_request_sync s on s.inquiry_id = i.id
      where o.hotel_id = ${hotel} and o.accepted_at is not null and s.acceptance_synced is not true
        and (s.last_error is null or s.next_attempt_at <= ${now})`;
  }

  async recordFailure(hotelId: string, inquiryId: string, now: Date, code: string) {
    await this.db`insert into client_request_sync (inquiry_id, hotel_id, attempt_count, next_attempt_at, last_error)
      values (${inquiryId}, ${hotelId}, 1, ${new Date(now.getTime() + 60_000)}, ${code})
      on conflict (inquiry_id) do update set attempt_count = client_request_sync.attempt_count + 1,
      next_attempt_at = ${now}::timestamptz + least(21600, 60 * power(2, least(client_request_sync.attempt_count, 9))) * interval '1 second',
      last_error = excluded.last_error, updated_at = now() where not client_request_sync.acceptance_synced`;
  }
}
