import { listConfiguredProjects } from "./config";
import { ContainerProjectType } from "./constants";
import type { HarborProject, Project, ProjectType } from "./types";
import { harborFetch } from "./utils";

const LIST_PROJECTS_URL = "/projects?page_size=100&with_detail=false";

function toProject(raw: HarborProject): Project {
  return {
    name: raw.name,
    projectId: raw.project_id,
    type: (raw.registry_id !== undefined
      ? ContainerProjectType.PROXY_CACHE
      : ContainerProjectType.PROJECT) as ProjectType,
    repoCount: raw.repo_count,
    createdAt: raw.creation_time,
  };
}

export async function listProjects(): Promise<Project[]> {
  const [data, configuredProjects] = await Promise.all([
    harborFetch<HarborProject[]>(LIST_PROJECTS_URL),
    listConfiguredProjects(),
  ]);
  const configuredProjectNames = new Set(
    configuredProjects.map((project) => project.name)
  );

  return data
    .filter((project) => configuredProjectNames.has(project.name))
    .map(toProject);
}
