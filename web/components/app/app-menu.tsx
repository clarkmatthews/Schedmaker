"use client";

import { useState } from "react";
import { Menu, X } from "lucide-react";
import { AppNav, type AppNavProps } from "@/components/app/app-nav";

export type { AppMenuCompany } from "@/components/app/app-nav";

/** The menu button for narrow screens; wide screens show the sidebar instead. */
export function AppMenu(props: Omit<AppNavProps, "onNavigate">) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative lg:hidden">
      <button
        type="button"
        className="rounded p-1.5 hover:bg-white/10"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>
      {open ? (
        <div className="absolute left-0 z-40 mt-2 max-h-[80vh] w-72 overflow-y-auto rounded-lg border border-border bg-white p-2 shadow-xl">
          <AppNav {...props} onNavigate={() => setOpen(false)} />
        </div>
      ) : null}
    </div>
  );
}
