"use client";

import React, { useMemo } from "react";

import type { Session } from "../types";
import { checkPermission } from "../utils/permission";

type StargateContextType = {
  session?: Session;
  permissions: string[];
  setPermissions: (permissions: string[]) => void;
  addPermissions: (permissions: string[]) => void;
  removePermissions: (permissions: string[]) => void;
};

// biome-ignore lint/suspicious/noEmptyBlockStatements: default noop
const noop = () => {};

const StargateContext = React.createContext<StargateContextType>({
  session: undefined,
  permissions: [],
  setPermissions: noop,
  addPermissions: noop,
  removePermissions: noop,
});

type StargateProviderProps = {
  children: React.ReactNode;
  session?: Session;
  permissions?: string[];
};

export const StargateProvider: React.FC<StargateProviderProps> = ({
  session,
  permissions: defaultPermissions = [],
  children,
}) => {
  const [permissions, setPermissions] =
    React.useState<string[]>(defaultPermissions);
  const extra = React.useRef<string[][]>([]);

  const contextValue = useMemo(() => {
    const addPermissions = (newPermissions: string[]) => {
      extra.current.push(newPermissions);
      setPermissions((prev) =>
        Array.from(new Set([...prev, ...newPermissions]))
      );
    };
    const removePermissions = (toBeRemoved: string[]) => {
      extra.current = extra.current.filter((arr) => arr !== toBeRemoved);
      const flattenedPermissions = Array.from(new Set(extra.current.flat()));
      setPermissions(flattenedPermissions);
    };

    return {
      session,
      permissions,
      setPermissions,
      addPermissions,
      removePermissions,
    };
  }, [session, permissions]);

  return (
    <StargateContext.Provider value={contextValue}>
      {children}
    </StargateContext.Provider>
  );
};

export const useSession = () => {
  const { session } = React.useContext(StargateContext);
  return session;
};

export const useLoginUserId = () => {
  const session = useSession();
  return session?.subject;
};

export const usePermissions = () => {
  const { permissions, addPermissions, removePermissions, setPermissions } =
    React.useContext(StargateContext);
  const handlers = useMemo(
    () => ({
      addPermissions,
      removePermissions,
      setPermissions,
    }),
    [addPermissions, removePermissions, setPermissions]
  );
  return [permissions, handlers] as const;
};

type PermissionGuardProps = {
  required: string;
  children: React.ReactNode | ((pass: boolean) => React.ReactNode);
};

export const PermissionGuard: React.FC<PermissionGuardProps> = ({
  required,
  children,
}) => {
  const [userPermissions] = usePermissions();
  const pass = checkPermission(userPermissions, required);

  if (typeof children === "function") {
    return children(pass);
  }
  return pass ? children : null;
};

export const PermissionInjector: React.FC<{
  permissions: string[];
  children?: React.ReactNode;
}> = ({ permissions, children }) => {
  const [, permissionHandler] = usePermissions();
  React.useEffect(() => {
    if (permissions && permissions.length > 0) {
      permissionHandler.addPermissions(permissions);
      return () => permissionHandler.removePermissions(permissions);
    }
  }, [
    permissions,
    permissionHandler.addPermissions,
    permissionHandler.removePermissions,
  ]);

  return children;
};
