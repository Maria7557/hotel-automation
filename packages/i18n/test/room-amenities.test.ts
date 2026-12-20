import { describe, expect, it } from "vitest";
import { normalizeRoomAmenities, rankRoomFeatures, roomAmenityLabel, roomAmenityOptions, roomFeatureMarker } from "../src/index.js";

describe("room features", () => {
  it("provides an Italian hotel label for every option and keeps the English selection stable", () => {
    const labels = roomAmenityOptions.map((key) => roomAmenityLabel(key, "it"));
    expect(labels).toEqual([
      "Camera premium",
      "Wi-Fi", "Aria condizionata", "Bagno privato", "Colazione", "Balcone", "Terrazza",
      "Vista mare", "Vista sulla città", "Vista sul cortile", "Cucina", "Minibar", "Macchina da caffè",
      "TV", "TV con canali Sky", "Servizio spiaggia", "Cassaforte", "Postazione di lavoro",
      "Camera insonorizzata", "Camera accessibile alle persone con disabilità", "Parcheggio",
    ]);
    expect(normalizeRoomAmenities(labels)).toEqual(roomAmenityOptions);
    expect(labels.map((label) => roomAmenityLabel(label, "en"))).toEqual(roomAmenityOptions);
  });

  it("merges legacy selections in order and leaves custom features alone", () => {
    const saved = ["wifi", "Aria condizionata", "Wi-Fi", "air_conditioning", "Air conditioning",
      "Cort view", "Vista cortile", "Settings", "Caffè del porto"];
    const features = normalizeRoomAmenities(saved);
    expect(features).toEqual(["Wi-Fi", "Air conditioning", "Courtyard view", "Settings", "Caffè del porto"]);
    expect(features.map((key) => roomAmenityLabel(key, "it")))
      .toEqual(["Wi-Fi", "Aria condizionata", "Vista sul cortile", "Settings", "Caffè del porto"]);
  });

  it("prefers exclusive features and reuses the catalogue ranking after rooms are filtered", () => {
    const rooms = [
      { amenities: ["Wi-Fi", "Balcony", "Vista sulla città", "City view"] },
      { amenities: ["Wi-Fi", "Balcone"] },
      { amenities: ["wifi"] },
    ];
    const ranked = rankRoomFeatures(rooms);
    expect(ranked).toEqual(["City view", "Balcony"]);
    expect(rooms.map(({ amenities }) => roomFeatureMarker(amenities, ranked)))
      .toEqual(["City view", "Balcony", undefined]);
    expect(rankRoomFeatures(rooms.slice(0, 1))).toEqual([]);
  });
});
