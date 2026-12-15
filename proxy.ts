import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes Clerk's auth state available to the app. Route protection is added in Step 3;
// it is UX only, Convex functions do the real authorization.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next.js internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
