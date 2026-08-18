import "./globals.css";

export const metadata = {
  metadataBase: new URL("https://little-landscapes.opendevboi.workers.dev"),
  title: "Little Landscapes · Open-source procedural world studio",
  description: "Shape stylized terrain, water, grass, trees, flowers, weather, and light directly in your browser.",
  openGraph: {
    title: "Little Landscapes",
    description: "An open-source procedural world studio for shaping tiny living worlds.",
    type: "website",
    url: "https://little-landscapes.opendevboi.workers.dev",
    siteName: "Little Landscapes",
    images: [{ url: "/social-card.png", width: 1731, height: 909, alt: "A stylized procedural valley with a winding river, evergreen forest, and layered mountains" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Little Landscapes",
    description: "An open-source procedural world studio for shaping tiny living worlds.",
    images: ["/social-card.png"],
  },
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
