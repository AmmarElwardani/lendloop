import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Sends signed-out visitors to sign-in. This is UX only: every Convex function
// checks identity and permissions itself, so skipping this proxy gains nothing.
const isPrivate = createRouteMatcher(["/tools(.*)", "/me(.*)", "/admin(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isPrivate(req)) await auth.protect();
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
