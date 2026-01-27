"use client";

import { Button } from "@repo/design/components/ui/button";
import { useEffect } from "react";

const SignOutPage = () => {
  useEffect(() => {
    fetch("/api/auth/logout", { method: "POST" }).then(() => {
      window.location.href = "/sign-in";
    });
  }, []);

  return (
    <div className="container py-16">
      <h1 className="font-semibold text-2xl">Signing out...</h1>
      <p className="mt-2 text-muted-foreground text-sm">
        If you are not redirected, click the button below.
      </p>
      <form action="/api/auth/logout" className="mt-6" method="post">
        <Button type="submit">Sign out</Button>
      </form>
    </div>
  );
};

export default SignOutPage;
