import { SignIn } from "@clerk/nextjs";

export default function SignInPage() {
  return (
    <main className="flex flex-1 items-center justify-center bg-page p-4">
      <SignIn appearance={{
          // Follows the app's palette (and its light/dark switch) through the
          // theme's CSS variables rather than fixed colours.
          variables: {
            colorPrimary: "var(--lc-copper)",
            colorPrimaryForeground: "var(--lc-on-copper)",
            colorBackground: "var(--lc-surface)",
            colorForeground: "var(--lc-ink)",
            colorMutedForeground: "var(--lc-muted)",
            colorInput: "var(--lc-page)",
            colorInputForeground: "var(--lc-ink)",
            fontFamily: "var(--font-atkinson)",
          },
        }} />
    </main>
  );
}
