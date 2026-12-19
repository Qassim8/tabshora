import {
  createBrowserRouter,
  Navigate,
  type RouteObject,
} from "react-router";
import { AppContextGate } from "@/auth/AppContextGate";
import { activeRoutes } from "./navigation";
import { RequireModule } from "./guards/RequireModule";
import { RequirePermission } from "./guards/RequirePermission";
import { RequireYear } from "./guards/RequireYear";
import { AppShell, type RouteHandle } from "./shell/AppShell";
import RouteError from "./pages/RouteError";
import { LegacyRedirect, PageFallback } from "./pages/RouteParts";
import type { AppRoute } from "./routes";

/** Every page is its own chunk, loaded on first visit. */
function toRouteObject(route: AppRoute): RouteObject {
  const handle: RouteHandle = { title: route.title };
  const path = route.path === "/" ? undefined : route.path.slice(1);
  const base = path === undefined ? { index: true as const } : { path };
  const { page } = route;

  if (route.status === "planned" || !page) {
    return {
      ...base,
      handle,
      lazy: async () => {
        const { default: Planned } = await import("./pages/Planned");
        return {
          Component: () => (
            <RequireModule route={route}>
              <RequirePermission route={route}>
                <Planned route={route} />
              </RequirePermission>
            </RequireModule>
          ),
        };
      },
    };
  }

  return {
    ...base,
    handle,
    lazy: async () => {
      const { default: Page } = await page();
      return {
        Component: () => (
          <RequireModule route={route}>
            <RequirePermission route={route}>
              <RequireYear route={route}>
                <Page />
              </RequireYear>
            </RequirePermission>
          </RequireModule>
        ),
      };
    },
  };
}

const devRoutes: RouteObject[] = import.meta.env.DEV
  ? [
      {
        path: "dev/ui",
        handle: { title: "مكتبة المكونات" } satisfies RouteHandle,
        lazy: async () => ({
          Component: (await import("./dev/UiShowcase")).default,
        }),
      },
    ]
  : [];

export const routes: RouteObject[] = [
  {
    path: "/login",
    handle: { title: "تسجيل الدخول" } satisfies RouteHandle,
    errorElement: <RouteError />,
    lazy: async () => ({
      Component: (await import("./pages/Login")).default,
    }),
  },
  {
    // The receipt's QR (DEC-029): public, no session, no shell.
    path: "/r/:token",
    handle: { title: "التحقق من إيصال" } satisfies RouteHandle,
    errorElement: <RouteError />,
    lazy: async () => ({
      Component: (await import("@/features/payments/pages/VerifyReceiptPage"))
        .default,
    }),
  },
  { path: "/dashboard/*", element: <LegacyRedirect /> },
  { path: "/classes", element: <Navigate to="/academic/sections" replace /> },
  {
    path: "/",
    element: (
      <AppContextGate>
        <AppShell />
      </AppContextGate>
    ),
    errorElement: <RouteError />,
    hydrateFallbackElement: <PageFallback />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          ...activeRoutes().map(toRouteObject),
          ...devRoutes,
          {
            path: "*",
            handle: { title: "الصفحة غير موجودة" } satisfies RouteHandle,
            lazy: async () => ({
              Component: (await import("./pages/NotFound")).default,
            }),
          },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
