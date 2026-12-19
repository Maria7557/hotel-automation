import { mockDashboard } from "../api/mock";
import { DEFAULT_GUEST_LANGUAGE } from "@hotel/contracts";
import type { ClientDeletionQuery, ClientListGroup } from "@hotel/contracts/clients";
import type { ClientFilterOptions, ClientFilters, ClientInput, ClientProfile, ClientHistory, ClientPage, HotelRequest } from "../api/types";

const requestLinks = new Map<string, string>();
const hiddenEnquiries = new Set<string>();
const contacts: ClientProfile[] = [];
let nextClientId = 1;
export function demoCreateClient(input: ClientInput) {
  const result = findOrCreateContact(input, "manual");
  demoChangeClientMembership(result.client.id, "add");
  return result;
}
function findOrCreateContact(input: ClientInput, source: ClientProfile["source"]) {
  const existing = contacts.find((c) => (input.email && c.email?.toLowerCase() === input.email.toLowerCase()) || (input.phone && c.phone === input.phone));
  if (existing) return { client: existing, created: false };
  const client: ClientProfile = { ...input, id: `demo-client-${nextClientId++}`, source, acceptedProposal: false, firstInquiryAt: null, lastInquiryAt: null, createdAt: new Date().toISOString(), requestCount: 0 };
  contacts.unshift(client);
  return { client, created: true };
}
export function demoAddRequestClient(id: string) {
  const client = syncDemoRequest(id);
  demoChangeClientMembership(client.id, "add");
  return client;
}
function syncDemoRequest(id: string) {
  if (requestLinks.has(id)) return demoGetClient(requestLinks.get(id)!);
  const request = mockDashboard.requests.find((r) => r.id === id);
  if (!request) throw new Error("Request was not found.");
  const client = findOrCreateContact({ name: request.guestName, email: request.email.recipient ?? `${id}@example.com`, phone: request.whatsapp.recipient ?? null, locale: request.locale ?? DEFAULT_GUEST_LANGUAGE, notes: "" }, "inquiry").client;
  demoLinkRequestClient(id, client.id);
  return client;
}
export function demoLinkRequestClient(inquiryId: string, clientId: string) {
  if (requestLinks.has(inquiryId)) return;
  const request = mockDashboard.requests.find(({ id }) => id === inquiryId);
  if (!request) throw new Error("Request was not found.");
  const client = demoGetClient(clientId);
  client.acceptedProposal ||= Boolean(request.acceptedAt);
  requestLinks.set(inquiryId, clientId);
  client.firstInquiryAt ??= request.receivedAt;
  client.lastInquiryAt = request.receivedAt;
  client.requestCount++;
}
for (const request of mockDashboard.requests) syncDemoRequest(request.id);

const inClients = (client: ClientProfile) => client.source === "manual" || client.acceptedProposal;
export function demoChangeClientMembership(id: string, action: "add" | "remove") {
  const client = demoGetClient(id);
  if (action === "add") {
    client.source = "manual";
    hiddenEnquiries.delete(id);
  } else {
    if (inClients(client)) throw new Error("This client is already in your contacts.");
    hiddenEnquiries.add(id);
  }
}
export function demoClientStatuses(ids: string[]) {
  return ids.map((inquiryId) => {
    const linkedId = requestLinks.get(inquiryId);
    const clientId = linkedId && inClients(demoGetClient(linkedId)) ? linkedId : null;
    return { inquiryId, inContacts: Boolean(clientId), clientId };
  });
}
// Demo fixtures implement the API contract without making reservation-detail requests.
export function demoClientFilterOptions(): ClientFilterOptions {
  return {
    rooms: [...new Set(mockDashboard.requests.map((request) => request.roomLabel))].map((name, index) => ({ id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, "0")}`, name, archived: false })),
    locales: [...new Set(contacts.map((client) => client.locale))].sort(),
  };
}
export function demoListClients(search: string, filters: ClientFilters = {}, group: ClientListGroup = "clients"): ClientPage {
  const query = search.trim().toLowerCase();
  const selectedRoom = demoClientFilterOptions().rooms.find((room) => room.id === filters.roomId)?.name;
  const inRange = (value: number, min?: number, max?: number) => (min === undefined || value >= min) && (max === undefined || value <= max);
  const hasStayFilters = [filters.stayFrom, filters.stayTo, filters.minGuests, filters.maxGuests, filters.minAdults, filters.maxAdults,
    filters.minChildren, filters.maxChildren, filters.minNights, filters.maxNights, filters.roomId, filters.mealPlan, filters.status].some((value) => value !== undefined);
  const matchesStay = (request: HotelRequest) => {
    const rooms = [request.occupancy, ...(request.acceptedAt ? [] : request.details?.additionalRooms?.map((room) => room.occupancy) ?? [])];
    const adults = rooms.reduce((total, room) => total + room.adults, 0);
    const childAges = rooms.flatMap((room) => room.childAges);
    const nights = (Date.parse(request.checkOut) - Date.parse(request.checkIn)) / 86_400_000;
    return (!filters.stayFrom || request.checkOut > filters.stayFrom) && (!filters.stayTo || request.checkIn <= filters.stayTo)
      && inRange(adults + childAges.length, filters.minGuests, filters.maxGuests)
      && inRange(adults, filters.minAdults, filters.maxAdults) && inRange(childAges.length, filters.minChildren, filters.maxChildren)
      && inRange(nights, filters.minNights, filters.maxNights) && (!filters.roomId || request.roomLabel === selectedRoom)
      && (!filters.mealPlan || request.mealPlan === filters.mealPlan) && (!filters.status || request.status === filters.status);
  };
  return { clients: contacts.filter((client) => {
    if (group === "clients" ? !inClients(client) : inClients(client) || hiddenEnquiries.has(client.id)) return false;
    if (![client.name, client.email, client.phone].some((value) => value?.toLowerCase().includes(query))) return false;
    if (filters.source && client.source !== filters.source || filters.locale && client.locale !== filters.locale) return false;
    if ((filters.contact === "email" || filters.contact === "both") && !client.email) return false;
    if ((filters.contact === "phone" || filters.contact === "both") && !client.phone) return false;
    if (filters.notes && Boolean(client.notes.trim()) !== (filters.notes === "with")) return false;
    if (filters.addedFrom && client.createdAt.slice(0, 10) < filters.addedFrom || filters.addedTo && client.createdAt.slice(0, 10) > filters.addedTo) return false;
    if (filters.reservations && (client.requestCount > 0) !== (filters.reservations === "with")) return false;
    return !hasStayFilters || mockDashboard.requests.some((request) => requestLinks.get(request.id) === client.id && matchesStay(request));
  }), nextCursor: null };
}
export function demoGetClient(id: string): ClientProfile {
  const client = contacts.find((item) => item.id === id);
  if (!client) throw new Error("Client was not found.");
  return client;
}
export function demoClientHistory(clientId: string): ClientHistory {
  return { requests: mockDashboard.requests.filter((r) => requestLinks.get(r.id) === clientId), nextCursor: null };
}

export function demoPreviewClientDeletion({ search, group, ...filters }: ClientDeletionQuery) {
  const ids = demoListClients(search, filters, group).clients.map(({ id }) => id).sort();
  return { ids, count: ids.length, revision: ids.join(",") };
}

export function demoDeleteClients(query: ClientDeletionQuery, revision: string) {
  const preview = demoPreviewClientDeletion(query);
  if (preview.revision !== revision) return null;
  const ids = new Set(preview.ids);
  for (const [requestId, clientId] of requestLinks) {
    if (ids.has(clientId)) requestLinks.delete(requestId);
  }
  for (let index = contacts.length - 1; index >= 0; index--) {
    const client = contacts[index]!;
    if (ids.has(client.id)) {
      contacts.splice(index, 1);
      hiddenEnquiries.delete(client.id);
    }
  }
  return { deleted: ids.size };
}
