import { useState } from "react";
import { toast } from "sonner";
import {
  BanIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PrinterIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { KeyValueList } from "@/components/ui/key-value-list";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { sampleDetails } from "../fixtures";
import { ShowcaseSection, Specimen, SpecimenGrid } from "../Specimen";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Overlays() {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [failOpen, setFailOpen] = useState(false);

  return (
    <ShowcaseSection
      id="overlays"
      title="الطبقات"
      description="Esc يغلق، والتركيز يبقى داخل النافذة ويعود إلى الزر بعد الإغلاق. Sheet يملأ الشاشة على الهاتف."
    >
      <SpecimenGrid>
        <Specimen label="Dialog">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">عرض بيانات الطالب</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>آلاء تركي الشمري</DialogTitle>
                <DialogDescription>بيانات مختصرة للطالب</DialogDescription>
              </DialogHeader>
              <KeyValueList items={sampleDetails} />
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">إغلاق</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Specimen>

        <Specimen label="Sheet: جانبي (sm / md / lg) ومن البداية">
          {(["sm", "md", "lg"] as const).map((size) => (
            <Sheet key={size}>
              <SheetTrigger asChild>
                <Button variant="outline">{size}</Button>
              </SheetTrigger>
              <SheetContent size={size}>
                <SheetHeader>
                  <SheetTitle>تعديل بيانات الطالب</SheetTitle>
                  <SheetDescription>المقاس {size}</SheetDescription>
                </SheetHeader>
                <div className="flex-1 overflow-y-auto px-4">
                  <KeyValueList items={sampleDetails} columns={1} />
                </div>
                <SheetFooter>
                  <SheetClose asChild>
                    <Button variant="outline">إغلاق</Button>
                  </SheetClose>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          ))}
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost">من البداية</Button>
            </SheetTrigger>
            <SheetContent side="start" size="sm">
              <SheetHeader>
                <SheetTitle>تصفية</SheetTitle>
                <SheetDescription>يفتح من جهة بداية السطر</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
        </Specimen>

        <Specimen label="ConfirmDialog">
          <Button variant="outline" onClick={() => setConfirmOpen(true)}>
            اعتماد السند
          </Button>
          <Button variant="destructive" onClick={() => setReasonOpen(true)}>
            إلغاء سند (سبب إلزامي)
          </Button>
          <Button variant="ghost" onClick={() => setFailOpen(true)}>
            تأكيد يفشل
          </Button>
          <ConfirmDialog
            open={confirmOpen}
            onOpenChange={setConfirmOpen}
            title="اعتماد السند رقم 1042؟"
            description="بعد الاعتماد يأخذ السند رقمه النهائي ولا يمكن تعديله، ويمكن إلغاؤه فقط."
            confirmLabel="اعتماد"
            onConfirm={async () => {
              await wait(900);
              toast.success("اعتُمد السند رقم 1042");
            }}
          />
          <ConfirmDialog
            open={reasonOpen}
            onOpenChange={setReasonOpen}
            title="إلغاء السند رقم 1042؟"
            description="يُسجَّل قيد عكسي في الصندوق وتُلغى توزيعات السند على الأقساط. السند يبقى في السجل بحالة ملغى."
            confirmLabel="إلغاء السند"
            cancelLabel="تراجع"
            tone="destructive"
            requireReason
            reasonLabel="سبب الإلغاء"
            onConfirm={async (reason) => {
              await wait(900);
              toast.success("أُلغي السند رقم 1042", { description: reason });
            }}
          />
          <ConfirmDialog
            open={failOpen}
            onOpenChange={setFailOpen}
            title="إقفال صندوق اليوم؟"
            confirmLabel="إقفال"
            onConfirm={async () => {
              await wait(700);
              toast.error("تعذّر إقفال الصندوق", {
                description: "توجد سندات مسودة لم تُعتمد بعد.",
              });
              throw new Error("rejected");
            }}
          />
        </Specimen>

        <Specimen label="DropdownMenu (الأسهم، Enter، Esc)">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                إجراءات السند
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuLabel>السند رقم 1042</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem>
                <PrinterIcon />
                طباعة
                <DropdownMenuShortcut dir="ltr">Ctrl P</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem disabled>
                <PencilIcon />
                تعديل (معتمد)
              </DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>إرسال إلى</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  <DropdownMenuItem>ولي الأمر</DropdownMenuItem>
                  <DropdownMenuItem>المحاسب</DropdownMenuItem>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                <BanIcon />
                إلغاء السند
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Specimen>

        <Specimen label="Tooltip / Popover">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="outline">مرّر المؤشر</Button>
            </TooltipTrigger>
            <TooltipContent>المتبقي يُحسب من الأقساط والتوزيعات</TooltipContent>
          </Tooltip>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline">تفاصيل المتبقي</Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72">
              <KeyValueList columns={1} items={sampleDetails.slice(0, 3)} />
            </PopoverContent>
          </Popover>
          <IconButton label="طباعة الكشف" icon={<PrinterIcon />} />
        </Specimen>

        <Specimen label="Toast">
          <Button
            variant="outline"
            onClick={() => toast.success("حُفظت بيانات الطالب")}
          >
            نجاح
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast.error("تعذّر الحفظ", {
                description: "انقطع الاتصال؛ أعد المحاولة.",
              })
            }
          >
            خطأ
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast("أُرسل كشف الحساب إلى ولي الأمر", {
                action: { label: "تراجع", onClick: () => undefined },
              })
            }
          >
            مع إجراء
          </Button>
        </Specimen>
      </SpecimenGrid>
    </ShowcaseSection>
  );
}
