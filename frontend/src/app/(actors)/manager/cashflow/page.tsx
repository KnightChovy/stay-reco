import { redirect } from "next/navigation";

// "Dòng tiền & đối soát" is now the default tab of "Hoa hồng & đối soát"; old links and bookmarks land there.
export default function Page() {
  redirect("/manager/transactions");
}
