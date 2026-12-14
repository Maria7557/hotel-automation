import type { RoomChartImport } from "@hotel/contracts";

export const roomImportExample = JSON.stringify({
  hotelName: "Casa Blu",
  categories: [{ name: "Classic", roomNumbers: ["101", "102"], maxGuests: 2 }],
  maxChildAge: 12,
  minNights: 7,
  periods: [{
    mealPlan: "BB",
    start: "2027-06-05",
    endInclusive: "2027-06-11",
    weeklyPrices: [
      { listCents: 70000, saleCents: 63000 },
      { listCents: 98000, saleCents: 88200 },
    ],
  }],
} satisfies RoomChartImport, null, 2);
