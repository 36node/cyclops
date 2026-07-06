export function formatApplicationDate(value: string | null) {
  if (!value) {
    return "--";
  }

  const date = new Date(value);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}.${month}.${day}`;
}

export function emptyText(value: string | null) {
  return value || "--";
}
