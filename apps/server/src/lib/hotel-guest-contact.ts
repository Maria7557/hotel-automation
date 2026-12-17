import { hotelProfileFields } from "@hotel/contracts";
import { isMailConnection, selectMailConnection } from "../repositories/mail-selection.js";
import type { ChannelRepository, ConnectionRecord } from "../repositories/types.js";

export function configuredSenderEmail(connection: ConnectionRecord | null): string | null {
  if (connection?.state !== "connected" || !connection.encryptedCredentials || !isMailConnection(connection)) return null;
  return hotelProfileFields.email.safeParse(connection.metadata.senderEmail).data ?? null;
}

export async function hotelSenderEmail(hotelId: string, channels: ChannelRepository): Promise<string | null> {
  const { connection } = selectMailConnection(await channels.listConnectionsForHotel(hotelId));
  return configuredSenderEmail(connection);
}

export async function hotelGuestContact<T extends { id: string; email: string | null }>(hotel: T, channels: ChannelRepository) {
  return { ...hotel, email: await hotelSenderEmail(hotel.id, channels) };
}
