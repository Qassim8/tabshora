import { useEffect } from "react";
import { useForm, useWatch } from "react-hook-form";
import { branchModeOf } from "@/hooks/useBranchMode";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { FormField } from "@/components/ui/form-field";
import { FormSheet } from "@/components/ui/form-sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useAllBranches,
  useCreateUser,
  useSchoolSettings,
  useUpdateUser,
} from "@/hooks/queries";
import { useFormKey } from "@/hooks/useFormKey";
import type { CreatedUser, UserListItem } from "@/shared/schemas";
import { roleAlwaysSchoolWide } from "@/shared/userRules";
import {
  toUserInput,
  userFormDefaults,
  UserFormSchema,
  type UserFormOutput,
  type UserFormValues,
} from "./userForm";

type Props = {
  /** null = a new user. */
  user: UserListItem | null;
  roles: { key: string; name: string }[];
  /** The role cannot change (the last owner, or yourself as owner). */
  roleLockedReason: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A new account: the page shows its temporary password once. */
  onCreated?: (created: CreatedUser) => void;
};

export function UserSheet({
  user,
  roles,
  roleLockedReason,
  open,
  onOpenChange,
  onCreated,
}: Props) {
  const key = useFormKey();
  const create = useCreateUser();
  const update = useUpdateUser();
  const branches = useAllBranches();
  const school = useSchoolSettings();
  const form = useForm<UserFormValues, unknown, UserFormOutput>({
    resolver: zodResolver(UserFormSchema),
    defaultValues: userFormDefaults(user),
  });
  const [roleKey, allBranches, branchIds] = useWatch({
    control: form.control,
    name: ["roleKey", "allBranches", "branchIds"],
  });
  const owner = roleAlwaysSchoolWide(roleKey);
  const activeBranches = (branches.data ?? []).filter(
    (b) => b.archivedAt === null,
  );
  // One branch only: the branch field is hidden and a new user is filled in.
  const { only } = branchModeOf(branches.data);
  const onlyId = only?.id ?? null;
  useEffect(() => {
    if (onlyId && user === null && !allBranches && branchIds.length === 0) {
      form.setValue("branchIds", [onlyId], { shouldValidate: true });
    }
  }, [onlyId, user, allBranches, branchIds.length, form]);

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={user ? `تعديل ${user.user.fullName}` : "مستخدم جديد"}
      description="الدور يحدد ما يراه المستخدم وما يفعله، والفروع تحدد أين."
      schoolWide
      form={form}
      onSubmit={async (v) => {
        const input = toUserInput(v, school.data?.defaultCountryCode);
        if (user) await update.mutateAsync({ id: user.user.id, input, key });
        else onCreated?.(await create.mutateAsync({ input, key }));
        if (user) toast.success("تم حفظ المستخدم");
        onOpenChange(false);
      }}
    >
      <FormField
        control={form.control}
        name="fullName"
        label="الاسم"
        required
        render={({ field, a11y }) => (
          <Input {...field} {...a11y} autoComplete="off" />
        )}
      />
      <FormField
        control={form.control}
        name="email"
        label="البريد الإلكتروني"
        required
        hint="هو اسم الدخول إلى النظام."
        render={({ field, a11y }) => (
          <Input
            {...field}
            {...a11y}
            type="email"
            dir="ltr"
            className="text-end"
            autoComplete="off"
          />
        )}
      />
      <FormField
        control={form.control}
        name="phone"
        label="الهاتف"
        render={({ field, a11y }) => <PhoneInput {...field} {...a11y} />}
      />
      <FormField
        control={form.control}
        name="roleKey"
        label="الدور"
        required
        hint={roleLockedReason ?? undefined}
        render={({ field, a11y }) => (
          <Select
            value={field.value}
            onValueChange={field.onChange}
            disabled={roleLockedReason !== null}
          >
            <SelectTrigger {...a11y} className="w-full">
              <SelectValue placeholder="اختر الدور" />
            </SelectTrigger>
            <SelectContent>
              {roles.map((r) => (
                <SelectItem key={r.key} value={r.key}>
                  {r.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />

      {roleKey !== "" &&
        onlyId === null &&
        (owner ? (
          <p className="text-small text-muted-foreground">
            المالك يرى كل الفروع.
          </p>
        ) : (
          <FormField
            control={form.control}
            name="branchIds"
            label="الفروع"
            required
            render={({ field }) => (
              <div className="grid gap-2">
                <div className="flex items-center gap-3 rounded-lg border p-3 max-md:min-h-11">
                  <Checkbox
                    id="user-all-branches"
                    checked={allBranches}
                    onCheckedChange={(c) =>
                      form.setValue("allBranches", c === true, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                  <Label htmlFor="user-all-branches">كل الفروع</Label>
                </div>
                {!allBranches &&
                  activeBranches.map((b) => {
                    const id = `user-branch-${b.id}`;
                    return (
                      <div
                        key={b.id}
                        className="flex items-center gap-3 rounded-lg border p-3 max-md:min-h-11"
                      >
                        <Checkbox
                          id={id}
                          checked={branchIds.includes(b.id)}
                          onCheckedChange={(c) =>
                            field.onChange(
                              c === true
                                ? [...branchIds, b.id]
                                : branchIds.filter((x) => x !== b.id),
                            )
                          }
                        />
                        <Label htmlFor={id}>{b.name}</Label>
                      </div>
                    );
                  })}
              </div>
            )}
          />
        ))}
    </FormSheet>
  );
}
