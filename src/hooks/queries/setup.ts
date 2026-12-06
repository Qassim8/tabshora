import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AcademicYearInput,
  AddSectionsInput,
  BranchInput,
  CopySectionsInput,
  GradeInput,
  Id,
  SectionInput,
  StageInput,
  UpdateSchoolInput,
  UpdateSectionInput,
} from "@/shared/schemas";
import { services } from "@/services";
import { queryKeys } from "./keys";
import { useQueryScope } from "./scope";

/* ---------- reads ---------- */

export function useSetupFacts() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.setupFacts(s),
    queryFn: () => services.school.getSetupFacts(),
    enabled: s.userId !== null,
  });
}

export function useAllBranches() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.allBranches(s),
    queryFn: () => services.school.listAllBranches(),
    enabled: s.userId !== null,
  });
}

export function useCurrencyLocked(enabled = true) {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.school.currencyLocked(s),
    queryFn: () => services.school.isCurrencyLocked(),
    enabled: s.userId !== null && enabled,
  });
}

export function useTerms() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.terms(s),
    queryFn: () => services.academic.listTerms(),
    enabled: s.userId !== null,
  });
}

export function useStructure() {
  const s = useQueryScope();
  return useQuery({
    queryKey: queryKeys.academic.structure(s),
    queryFn: () => services.academic.structure(),
    enabled: s.userId !== null,
  });
}

/* ---------- writes ---------- */

/**
 * Setup changes are rare and reach many screens (names in lists, the
 * context bar, the checklist), so every query is refreshed.
 */
function useRefreshAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useUpdateSchool() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: UpdateSchoolInput) =>
      services.school.updateSettings(input),
    onSuccess: refresh,
  });
}

export function useCreateBranch() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: BranchInput) => services.school.createBranch(input),
    onSuccess: refresh,
  });
}

export function useUpdateBranch() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (v: { id: Id; input: BranchInput }) =>
      services.school.updateBranch(v.id, v.input),
    onSuccess: refresh,
  });
}

export function useArchiveBranch() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: Id) => services.school.archiveBranch(id),
    onSuccess: refresh,
  });
}

export function useRestoreBranch() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: Id) => services.school.restoreBranch(id),
    onSuccess: refresh,
  });
}

export function useCreateYear() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: AcademicYearInput) =>
      services.academic.createYear(input),
    onSuccess: refresh,
  });
}

export function useUpdateYear() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (v: { id: Id; input: AcademicYearInput }) =>
      services.academic.updateYear(v.id, v.input),
    onSuccess: refresh,
  });
}

export function useSetCurrentYear() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: Id) => services.academic.setCurrentYear(id),
    onSuccess: refresh,
  });
}

export function useArchiveYear() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: Id) => services.academic.archiveYear(id),
    onSuccess: refresh,
  });
}

type StructureAction =
  | { type: "template" }
  | { type: "createStage"; input: StageInput }
  | { type: "renameStage"; id: Id; input: StageInput }
  | { type: "moveStage"; id: Id; direction: "up" | "down" }
  | { type: "deleteStage"; id: Id }
  | { type: "archiveStage"; id: Id }
  | { type: "createGrade"; input: GradeInput }
  | { type: "renameGrade"; id: Id; input: { name: string } }
  | { type: "moveGrade"; id: Id; direction: "up" | "down" }
  | { type: "deleteGrade"; id: Id }
  | { type: "archiveGrade"; id: Id };

/** One mutation for every stage/grade change of the structure screen. */
export function useStructureAction() {
  const refresh = useRefreshAll();
  const a = services.academic;
  return useMutation({
    mutationFn: async (action: StructureAction): Promise<void> => {
      switch (action.type) {
        case "template":
          await a.applyStructureTemplate();
          return;
        case "createStage":
          await a.createStage(action.input);
          return;
        case "renameStage":
          await a.renameStage(action.id, action.input);
          return;
        case "moveStage":
          return a.moveStage(action.id, action.direction);
        case "deleteStage":
          return a.deleteStage(action.id);
        case "archiveStage":
          return a.archiveStage(action.id);
        case "createGrade":
          await a.createGrade(action.input);
          return;
        case "renameGrade":
          await a.renameGrade(action.id, action.input);
          return;
        case "moveGrade":
          return a.moveGrade(action.id, action.direction);
        case "deleteGrade":
          return a.deleteGrade(action.id);
        case "archiveGrade":
          return a.archiveGrade(action.id);
      }
    },
    onSuccess: refresh,
  });
}

export function useCreateSection() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: SectionInput) => services.academic.createSection(input),
    onSuccess: refresh,
  });
}

export function useUpdateSection() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (v: { id: Id; input: UpdateSectionInput }) =>
      services.academic.updateSection(v.id, v.input),
    onSuccess: refresh,
  });
}

export function useAddSections() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: AddSectionsInput) =>
      services.academic.addSections(input),
    onSuccess: refresh,
  });
}

export function useCopySections() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (input: CopySectionsInput) =>
      services.academic.copySections(input),
    onSuccess: refresh,
  });
}

export function useArchiveSection() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: Id) => services.academic.archiveSection(id),
    onSuccess: refresh,
  });
}

export function useDeleteSection() {
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: (id: Id) => services.academic.deleteSection(id),
    onSuccess: refresh,
  });
}
