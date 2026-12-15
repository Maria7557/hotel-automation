import { BedDouble } from "lucide-react-native";
import { t } from "../i18n";
import { CalendarMenu } from "./CalendarMenu";
import { stayTypes, toggleType, type StayType } from "./schedule";

export function StayTypeFilter({ value, onChange }: { value: StayType[]; onChange: (selection: StayType[]) => void }) {
  return <CalendarMenu<StayType | "All"> icon={BedDouble} placement="StayTypeFilter.open"
    label={t("Stay type")} value={value.length ? value : ["All"]} active={value.length > 0}
    options={(["All", ...stayTypes] as const).map((type) => ({ value: type, label: t(type) }))}
    onChange={(type) => onChange(toggleType(value, type))} />;
}
