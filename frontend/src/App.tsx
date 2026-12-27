import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";

const AppShell = lazy(() =>
  import("./components/layout/AppShell").then((m) => ({ default: m.AppShell })),
);
const AboutPage = lazy(() =>
  import("./components/about/AboutPage").then((m) => ({ default: m.AboutPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ErrorBoundary what="DejaView" className="mx-auto max-w-md px-6 pt-24">
          <BrowserRouter>
            <Suspense fallback={null}>
              <Routes>
                <Route path="/about" element={<AboutPage />} />
                <Route path="*" element={<AppShell />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ErrorBoundary>
      </MotionConfig>
    </QueryClientProvider>
  );
}
