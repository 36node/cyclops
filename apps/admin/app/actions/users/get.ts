"use server";

type UserInfo = {
  name?: string;
  avatar?: string;
  color: string;
};

const colors = [
  "var(--color-red-500)",
  "var(--color-orange-500)",
  "var(--color-amber-500)",
  "var(--color-yellow-500)",
  "var(--color-lime-500)",
  "var(--color-green-500)",
  "var(--color-emerald-500)",
  "var(--color-teal-500)",
  "var(--color-cyan-500)",
  "var(--color-sky-500)",
  "var(--color-blue-500)",
  "var(--color-indigo-500)",
  "var(--color-violet-500)",
  "var(--color-purple-500)",
  "var(--color-fuchsia-500)",
  "var(--color-pink-500)",
  "var(--color-rose-500)",
];

export const getUsers = async (
  userIds: string[]
): Promise<{ data: UserInfo[] } | { error: unknown }> => {
  try {
    // Demo auth: without Clerk we don't have org membership info.
    // Return placeholder user meta based on the requested ids.
    const data: UserInfo[] = userIds.map((id) => ({
      name: id,
      avatar: "",
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    await Promise.resolve();

    return { data };
  } catch (error) {
    return { error };
  }
};
