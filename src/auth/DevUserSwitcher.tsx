import { useQueryClient } from "@tanstack/react-query";
import { dataSource } from "@/services";
import { useAppContext } from "@/stores/appContext";
import { useDemoUsers } from "@/hooks/queries";

const enabled = import.meta.env.DEV && dataSource === "mock";

/** Development + mock data only: act as one of the demo users. */
export function DevUserSwitcher() {
  const { currentUserId, setCurrentUser } = useAppContext();
  const users = useDemoUsers(enabled);
  const qc = useQueryClient();
  if (!enabled) return null;

  return (
    <label className="flex items-center gap-2 rounded-2xl border border-dashed border-amber-400 bg-amber-50 px-3 py-1 text-xs text-amber-800">
      <span>مستخدم تجريبي</span>
      <select
        className="bg-transparent outline-none"
        value={currentUserId ?? ""}
        onChange={(e) => {
          // Drop cached data of the previous user before switching.
          qc.clear();
          setCurrentUser(e.target.value);
        }}
      >
        {users.data?.map((u) => (
          <option key={u.id} value={u.id}>
            {u.fullName} — {u.roleNames.join("، ")}
          </option>
        ))}
      </select>
    </label>
  );
}
