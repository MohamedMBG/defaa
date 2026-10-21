import { lazy, Suspense, useState, type ComponentProps } from "react";
import { CalendarDays } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const DateTimePickerCalendar = lazy(() => import("./date-time-picker-calendar"));

type DateTimeInputProps = Omit<
  ComponentProps<typeof Input>,
  "type" | "value" | "onChange" | "min" | "max"
> & {
  type: "date" | "datetime-local";
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
};

function parseDay(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return undefined;
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return day.getFullYear() === Number(match[1]) &&
    day.getMonth() === Number(match[2]) - 1 &&
    day.getDate() === Number(match[3])
    ? day
    : undefined;
}

function dayValue(day: Date): string {
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
}

export function DateTimeInput({
  type,
  value,
  onChange,
  className,
  disabled,
  min,
  max,
  id,
  ...props
}: DateTimeInputProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draftDay, setDraftDay] = useState<Date | undefined>();
  const [draftTime, setDraftTime] = useState("");
  const dateTime = type === "datetime-local";
  const candidate = draftDay && draftTime ? `${dayValue(draftDay)}T${draftTime}` : "";
  const outOfRange = Boolean(candidate && ((min && candidate < min) || (max && candidate > max)));

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Input
        {...props}
        id={id}
        type={type}
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 date-time-native-input"
      />
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setDraftDay(parseDay(value));
            setDraftTime(value.slice(11, 16));
          }
          setOpen(nextOpen);
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={disabled}
            aria-label={t("datePicker.open")}
            className="shrink-0"
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2" dir="rtl">
          <Suspense fallback={<p className="p-4 text-sm">{t("datePicker.loading")}</p>}>
            <DateTimePickerCalendar
              selected={draftDay}
              min={min}
              max={max}
              onSelect={(day) => {
                if (dateTime) setDraftDay(day);
                else {
                  onChange(dayValue(day));
                  setOpen(false);
                }
              }}
            />
          </Suspense>
          {dateTime && (
            <div className="border-t border-border p-2">
              <Label htmlFor={`${id}-picker-time`}>{t("datePicker.time")}</Label>
              <input
                id={`${id}-picker-time`}
                type="time"
                value={draftTime}
                onChange={(event) => setDraftTime(event.target.value)}
                className="mt-2 h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <Button
                type="button"
                className="mt-3 w-full"
                disabled={!candidate || outOfRange}
                onClick={() => {
                  onChange(candidate);
                  setOpen(false);
                }}
              >
                {t("datePicker.apply")}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
