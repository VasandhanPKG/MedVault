/**
 * How patient details are shown when they are missing. These screens are read by
 * emergency responders, so a blank must look blank: never fall back to sample values.
 */

export const BLOOD_GROUP_OPTIONS = [
  ...["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => ({ value: group, label: group })),
  { value: "Unknown", label: "Don't know" },
];

const EMPTY_VALUES = new Set(["", "unspecified", "not specified", "not set"]);

export const hasValue = (value: unknown): value is string =>
  typeof value === "string" && !EMPTY_VALUES.has(value.trim().toLowerCase());

export const displayValue = (value: unknown, fallback = "Not set"): string =>
  hasValue(value) ? value : fallback;

/** Numbers earlier versions filled in automatically; they belong to nobody the patient chose. */
export const isPlaceholderPhone = (phone: unknown): boolean =>
  typeof phone === "string" && /(0{10}|980000000[01])$/.test(phone.replace(/\D/g, ""));

/** The emergency contact as entered by the patient, without auto-filled placeholders. */
export const realEmergencyContact = (contact: any): { name: string; relation: string; phone: string } => {
  if (!contact || isPlaceholderPhone(contact.phone)) return { name: "", relation: "", phone: "" };
  return {
    name: hasValue(contact.name) ? contact.name : "",
    relation: hasValue(contact.relation) ? contact.relation : "",
    phone: hasValue(contact.phone) ? contact.phone : "",
  };
};
