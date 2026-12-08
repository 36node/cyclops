export type User = {
  id: string;
  username: string;
  avatar?: string;
  name: string;
  ns: string;
  phone?: string | null;
  roles: string[];
  active?: boolean;
  expireAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
};
