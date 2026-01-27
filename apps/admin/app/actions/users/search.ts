"use server";

export const searchUsers = async (
  query: string
): Promise<
  | {
      data: string[];
    }
  | {
      error: unknown;
    }
> => {
  try {
    // Demo auth: without Clerk/organizations we don't have a directory to search.
    // Return an empty list to keep collaboration UI functional.
    // biome-ignore lint/complexity/noVoid: ignore query
    void query;
    await Promise.resolve();
    return { data: [] };
  } catch (error) {
    return { error };
  }
};
