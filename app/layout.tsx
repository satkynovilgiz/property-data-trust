import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { setReviewer } from "./actions";
import "./globals.css";

export const metadata: Metadata = {
  title: "Property Data Trust",
  description: "Turns messy property listings into data people can trust, with a record of every fix.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const name = (await cookies()).get("reviewer")?.value ?? "";
  return (
    <html lang="en">
      <body>
        <header className="top">
          <Link href="/" className="brand"><span className="logo">◆</span> Property Data Trust</Link>
          <nav>
            <Link href="/">Dashboard</Link>
            <Link href="/review">Review queue</Link>
            <Link href="/rules">Rules</Link>
          </nav>
          <form action={setReviewer} className="who">
            <label htmlFor="who">Reviewing as</label>
            <input id="who" name="name" defaultValue={name} placeholder="Your name" maxLength={60} />
            <button className="btn small">Save</button>
          </form>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
