import type { Metadata } from "next";
import { Studio } from "@/components/studio/Studio";

export const metadata: Metadata = {
  title: "Studio",
  description: "Drop in raw captures, pick a theme, write the captions and download store-size screenshots. Everything runs in your browser.",
  alternates: { canonical: "/studio" },
};

export default function StudioPage() {
  return <Studio />;
}
