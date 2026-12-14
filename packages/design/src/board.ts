function boardLine(filled: number, total: number) {
  return { coverage: `${filled}/${total}`, width: `${filled / total * 100}%` } as const;
}

// Board is a meal entitlement, independent of workflow/status colors.
export const boardAppearance = {
  BB: { line: boardLine(1, 3), fill: "#BDD2C3", track: "#96989A", background: "#F0F1F2", text: "#343A37", border: "#E0E2E4" },
  HB: { line: boardLine(1, 2), fill: "#5EDB95", track: "#96989A", background: "rgba(135, 220, 175, 0.25)", text: "#343A37", border: "#C1DCCE" },
  FB: { line: boardLine(3, 3), fill: "#12B55C", track: "#96989A", background: "rgba(135, 220, 175, 0.25)", text: "#000000", border: "#99DEB4" },
} as const;
