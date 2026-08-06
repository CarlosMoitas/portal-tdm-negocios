export const PROJECTS = [
  {
    id: "abertura-contas",
    name: "Abertura de Contas",
    tdmProjectName: "Abertura de Contas",
    tdmVersionName: "1.0",
    tdmProjectId: 2476,
    tdmVersionId: 2477,
  },
  { id: "emprestimos", name: "Empréstimos" },
  { id: "cartoes", name: "Cartões" },
  { id: "cadastro", name: "Cadastro" },
];

export function getSelectedProjectMeta(selectedProject) {
  return PROJECTS.find((project) => project.id === selectedProject) || null;
}
