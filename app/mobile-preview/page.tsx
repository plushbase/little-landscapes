import type { Metadata } from "next";
import { MobileLandscapePreview } from "../components/MobileLandscapePreview";

export const metadata: Metadata = {
  title: "Mobile Preview · Little Landscapes",
  description: "A full-screen mobile preview of the current Little Landscapes generator.",
};

export default function MobilePreviewPage() {
  return <MobileLandscapePreview />;
}
