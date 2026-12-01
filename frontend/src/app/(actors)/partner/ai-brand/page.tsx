import { redirect } from "next/navigation";

/** The AI settings moved into a sheet of "Bài đăng AI"; old links and bookmarks open it there. */
export default function Page() {
  redirect("/partner/content-approvals?settings=voice");
}
