import { ModeToggle } from "@repo/ui/components/mode-toggle";
import Image from "next/image";
import type { ReactNode } from "react";

import loginBg from "@/app/(unauthenticated)/login.avif";

type AuthLayoutProps = {
  readonly children: ReactNode;
};

const AuthLayout = ({ children }: AuthLayoutProps) => (
  <div className="container relative grid h-dvh flex-col items-center justify-center lg:max-w-none lg:grid-cols-2 lg:px-0">
    <div className="absolute top-4 right-4 z-20">
      <ModeToggle />
    </div>
    <div className="relative hidden h-full flex-col overflow-hidden bg-muted lg:flex dark:border-r">
      <Image
        alt="Cyclops"
        className="object-cover"
        fill
        priority
        sizes="50vw"
        src={loginBg}
      />
    </div>
    <div className="lg:p-8">
      <div className="mx-auto flex w-full max-w-[400px] flex-col justify-center space-y-6">
        {children}
      </div>
    </div>
  </div>
);

export default AuthLayout;
