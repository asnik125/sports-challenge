import { doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";

const LEGACY_TEST_TOOLS_DEFAULT =
  process.env.NEXT_PUBLIC_TEST_TOOLS !== "false";

export async function getTestToolsEnabled() {
  try {
    const snap = await getDoc(doc(db, "settings", "app"));
    if (snap.exists() && typeof snap.data().testToolsEnabled === "boolean") {
      return snap.data().testToolsEnabled as boolean;
    }
  } catch (error) {
    console.warn("Could not load app feature settings; using legacy default.", error);
  }

  return LEGACY_TEST_TOOLS_DEFAULT;
}
