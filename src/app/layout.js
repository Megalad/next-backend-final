import "./globals.css";

export const metadata = {
  title: "Library Management API",
  description: "Next.js backend for the Library Management System",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
