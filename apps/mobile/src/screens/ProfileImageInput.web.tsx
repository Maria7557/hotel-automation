import { useState } from "react";
import { ImagePlus } from "lucide-react-native";
import { theme } from "@hotel/design";
import { actions } from "../monitoring/actions";
import type { ProfileImageInputProps } from "./ProfileImageInput";

export function ProfileImageInput({ label, disabled, multiple, onSelect }: ProfileImageInputProps) {
  const [focused, setFocused] = useState(false);
  const placement = multiple ? "HotelProfileScreen.pickPhotos" : "HotelProfileScreen.pickLogo";

  return (
    <label style={{
      position: "relative", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: theme.controls.helperGap,
      boxSizing: "border-box", minHeight: theme.controls.inputHeight, paddingInline: theme.spacing[3],
      borderRadius: theme.radii.md, border: `1px solid ${theme.colors.borderStrong}`, background: theme.colors.surface,
      color: theme.colors.action, fontFamily: `${theme.typography.button.fontFamily}, sans-serif`,
      fontSize: theme.typography.button.fontSize, lineHeight: `${theme.typography.button.lineHeight}px`,
      opacity: disabled ? 0.5 : 1, outline: focused ? `2px solid ${theme.colors.action}` : undefined, outlineOffset: 2,
    }}>
      <ImagePlus size={theme.controls.actionIconSize} aria-hidden />
      {label}
      <input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple={multiple} disabled={disabled}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onChange={(event) => actions.run(`ui.${placement}.select`, placement, () => {
          const input = event.currentTarget;
          const files = Array.from(input.files ?? []);
          input.value = "";
          if (files.length) return onSelect(files);
        }, "manual")}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: disabled ? "default" : "pointer" }}
      />
    </label>
  );
}
