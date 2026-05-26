import type { ApplicationVariableField } from "@/features/application";

const CRON_SPACE_PATTERN = /\s+/;
const CRON_NUMBER_PATTERN = /^\d+$/;
const NON_NEGATIVE_INTEGER_PATTERN = /^\d+$/;

function isIntegerInRange(value: string, min: number, max: number) {
  if (!CRON_NUMBER_PATTERN.test(value)) {
    return false;
  }
  const numberValue = Number(value);
  return numberValue >= min && numberValue <= max;
}

function isCronBasePart(value: string, min: number, max: number) {
  if (value === "*") {
    return true;
  }

  const [start, end] = value.split("-");
  if (end === undefined) {
    return isIntegerInRange(start, min, max);
  }
  if (!(isIntegerInRange(start, min, max) && isIntegerInRange(end, min, max))) {
    return false;
  }
  return Number(start) <= Number(end);
}

function isCronListPart(value: string, min: number, max: number) {
  const [base, step] = value.split("/");
  if (step !== undefined && !isIntegerInRange(step, 1, max)) {
    return false;
  }
  return isCronBasePart(base, min, max);
}

function isCronField(value: string, min: number, max: number) {
  return value
    .split(",")
    .every((part) => part && isCronListPart(part, min, max));
}

function isCronSchedule(value: string) {
  const fields = value.trim().split(CRON_SPACE_PATTERN);
  if (fields.length !== 5) {
    return false;
  }

  const ranges = [
    [0, 59],
    [0, 23],
    [1, 31],
    [1, 12],
    [0, 7],
  ] as const;
  return fields.every((field, index) => {
    const [min, max] = ranges[index];
    return isCronField(field, min, max);
  });
}

function validateVariableValue(field: ApplicationVariableField, value: string) {
  const trimmedValue = value.trim();
  if (!trimmedValue) {
    return "参数值不能为空";
  }

  const inputType = field.input?.type;
  if (inputType === "boolean" && !["false", "true"].includes(trimmedValue)) {
    return "参数值必须为 true 或 false";
  }
  if (
    inputType === "number" &&
    !NON_NEGATIVE_INTEGER_PATTERN.test(trimmedValue)
  ) {
    return "参数值必须为非负整数";
  }
  if (inputType === "cron" && !isCronSchedule(trimmedValue)) {
    return "参数值必须为合法的 5 段 cron schedule";
  }
}

export function validateVariables(
  fields: ApplicationVariableField[],
  values: Record<string, string>
) {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const error = validateVariableValue(field, values[field.key] ?? "");
      return error ? [[field.key, error]] : [];
    })
  );
}
