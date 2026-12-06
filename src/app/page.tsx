import { auth } from "@clerk/nextjs/server";
import { RecordScreen } from "@/components/RecordScreen";
import { Landing } from "@/components/Landing";

// "/" is public (see middleware.ts): signed in it's Record, exactly as before;
// signed out it explains what this is instead of bouncing straight to auth.
export default async function Home(): Promise<React.JSX.Element> {
  const { userId } = await auth();
  return userId ? <RecordScreen /> : <Landing />;
}
