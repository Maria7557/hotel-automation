import { Button } from "@/components/ui";
import { ImagePlus } from "lucide-react-native";

export type ProfileImageInputProps = {
  label: string;
  disabled: boolean;
  multiple?: boolean;
  placement?: string;
  onSelect: (files?: File[]) => Promise<void>;
};

export function ProfileImageInput({ label, disabled, multiple, onSelect, placement = multiple ? "HotelProfileScreen.pickPhotos" : "HotelProfileScreen.pickLogo" }: ProfileImageInputProps) {
  return (
    <Button signalAction={`ui.${placement}.press`} signalPlacement={placement} variant="secondary" icon={ImagePlus} disabled={disabled} onPress={onSelect}>
      {label}
    </Button>
  );
}
