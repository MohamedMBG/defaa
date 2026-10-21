import { arMA } from "date-fns/locale";

import { Calendar } from "@/components/ui/calendar";
import { useI18n } from "@/lib/i18n";

type Props = {
  selected?: Date;
  min?: string;
  max?: string;
  onSelect: (day: Date) => void;
};

export default function DateTimePickerCalendar({ selected, min, max, onSelect }: Props) {
  const { t } = useI18n();
  return (
    <Calendar
      mode="single"
      locale={arMA}
      dir="rtl"
      captionLayout="dropdown"
      // shortcut: the menu covers modern cabinet records; dates outside it remain keyboard-editable.
      startMonth={new Date(1900, 0)}
      endMonth={new Date(2100, 11)}
      weekStartsOn={1}
      selected={selected}
      defaultMonth={selected ?? new Date()}
      onSelect={(day) => day && onSelect(day)}
      disabled={(day) =>
        Boolean(
          (min && dayValue(day) < min.slice(0, 10)) || (max && dayValue(day) > max.slice(0, 10)),
        )
      }
      formatters={{
        formatMonthDropdown: (day) =>
          new Intl.DateTimeFormat("ar-MA", { month: "long" }).format(day),
      }}
      labels={{
        labelNav: () => t("datePicker.navigation"),
        labelPrevious: () => t("datePicker.previousMonth"),
        labelNext: () => t("datePicker.nextMonth"),
        labelMonthDropdown: () => t("datePicker.month"),
        labelYearDropdown: () => t("datePicker.year"),
        labelDayButton: (day, modifiers) =>
          [
            modifiers.today ? t("datePicker.today") : null,
            modifiers.selected ? t("datePicker.selected") : null,
            new Intl.DateTimeFormat("ar-MA", {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            }).format(day),
          ]
            .filter(Boolean)
            .join("، "),
      }}
    />
  );
}

function dayValue(day: Date): string {
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}
