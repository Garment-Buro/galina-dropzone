import type { LetteringFont } from "@/lib/contracts";

export const letteringFontOptions: readonly { value: LetteringFont; label: string }[] = [
  { value: "grotesk", label: "Гротеск" },
  { value: "college", label: "Колледж" },
  { value: "script", label: "Рукописный" },
  { value: "gothic", label: "Готический" },
  { value: "antiqua", label: "Антиква" },
];

export const letteringInkOptions = [
  { value: "#f5f4f0", label: "Белый" },
  { value: "#c5c5c5", label: "Серебристый" },
  { value: "#969696", label: "Серый" },
  { value: "#29292a", label: "Чёрный" },
  { value: "#d6c8b9", label: "Бежевый" },
  { value: "#7e7c6a", label: "Оливковый" },
  { value: "#4e4138", label: "Коричневый" },
];
