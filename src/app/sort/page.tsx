import { Suspense } from "react";
import { SortScreen } from "@/components/SortScreen";

// SortScreen keeps list vs. focus mode in the URL (?mode=focus) via
// useSearchParams, which needs a Suspense boundary on a prerendered route.
export default function SortPage(): React.JSX.Element {
  return (
    <Suspense>
      <SortScreen />
    </Suspense>
  );
}
