export type SettingsSectionId =
  | "company"
  | "hours"
  | "scheduling"
  | "staffing"
  | "mms"
  | "teams"
  | "responsibilities"
  | "roles"
  | "agents"
  | "audit";

export type SettingsSection = {
  id: SettingsSectionId;
  label: string;
};

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "company", label: "Company" },
  { id: "hours", label: "Hours" },
  { id: "scheduling", label: "Scheduling" },
  { id: "staffing", label: "Staffing and shifts" },
  { id: "mms", label: "MMS" },
  { id: "teams", label: "Teams" },
  { id: "responsibilities", label: "Responsibilities" },
  { id: "roles", label: "Roles" },
  { id: "agents", label: "AI agents" },
  { id: "audit", label: "Audit log" },
];
