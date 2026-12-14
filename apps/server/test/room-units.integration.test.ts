import { randomUUID } from "node:crypto";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/db/client.js";
import { createPostgresRepositories } from "../src/repositories/postgres.js";

const databaseUrl = process.env.INVENTORY_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("physical room inventory", () => {
  it("arbitrates concurrent assignments and preserves identity across category changes", async () => {
    const core = createDatabase(databaseUrl!);
    const app = await createApp({
      env: { AUTH_SECRET: "room-test-secret-that-is-at-least-32-characters", SESSION_TTL_DAYS: 30, corsOrigins: [] },
      repositories: createPostgresRepositories(core.db), logger: false,
    });
    const email = `inventory-${randomUUID()}@example.com`;
    let hotelId: string | undefined;
    try {
      await migrate(core.db, { migrationsFolder: "./drizzle" });
      const owner = await app.inject({ method: "POST", url: "/v1/auth/register", payload: { email, password: "a-strong-password" } });
      const headers = { authorization: `Bearer ${owner.json().data.accessToken}` };
      const hotel = await app.inject({ method: "POST", url: "/v1/hotel", headers, payload: { name: "Test", city: "Firenze" } });
      hotelId = hotel.json().data.hotel.id as string;
      const create = (name: string, roomNumbers: string[]) => app.inject({
        method: "POST", url: "/v1/rooms", headers, payload: { name, maxAdults: 2, maxGuests: 2, roomNumbers },
      });
      const [winner, loser] = (await Promise.all([create("Double", ["01", "2A"]), create("Twin", ["01", "2a"])]))
        .sort((a, b) => a.statusCode - b.statusCode);
      expect(winner?.statusCode, winner?.body).toBe(201);
      expect(loser?.statusCode, loser?.body).toBe(409);
      expect(loser!.json().error.code).toBe("ROOM_NUMBER_CONFLICT");
      const first = winner!.json().data.room.id;
      const units = () => core.client`SELECT id, room_id, number FROM room_units WHERE hotel_id = ${hotelId!} ORDER BY number`;
      const before = await units();
      expect(before).toMatchObject([{ number: "01", room_id: first }, { room_id: first }]);
      const second = (await create("Standard", ["3"])).json().data.room.id;
      const edit = (roomId: string, roomNumbers: string[]) => app.inject({ method: "PATCH", url: `/v1/rooms/${roomId}`, headers, payload: { roomNumbers } });
      expect((await edit(second, ["2a", "4"])).statusCode).toBe(409);
      expect((await units()).map((unit) => unit.room_id)).toEqual([first, first, second]);
      expect((await edit(first, ["2A"])).statusCode).toBe(200);
      expect((await edit(second, ["01", "3"])).statusCode).toBe(200);
      expect(await units()).toMatchObject([
        { id: before[0]!.id, number: "01", room_id: second },
        { id: before[1]!.id, number: "2A", room_id: first }, { number: "3", room_id: second },
      ]);
      expect((await app.inject({ method: "DELETE", url: `/v1/rooms/${first}`, headers })).statusCode).toBe(204);
      expect((await units())[1]).toMatchObject({ id: before[1]!.id, room_id: null });
      expect((await edit(second, ["01", "2a", "3"])).statusCode).toBe(200);
      expect((await units())[1]).toMatchObject({ id: before[1]!.id, room_id: second });
    } finally {
      await app.close();
      if (hotelId) await core.client`DELETE FROM hotels WHERE id = ${hotelId}`;
      await core.client`DELETE FROM users WHERE email = ${email}`;
      await core.client.end();
    }
  }, 20_000);
});
