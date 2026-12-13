import type { Contribution } from '../../utils/contributionAgreement';
import type { StationDraft } from './workspaceSubmission';
import { buildWorkspaceSubmission, type CitySubmission, type StationWorkspacePlan, type WorkspaceStep } from './workspaceSubmission';

export interface WorkspaceGateway {
  planRename(draft: StationDraft): Promise<StationWorkspacePlan>;
  submitCity(city: string, group: Pick<CitySubmission, 'items' | 'photos'>, contribution: Contribution): Promise<void>;
}

export async function submitWorkspace(
  gateway: WorkspaceGateway,
  steps: WorkspaceStep[],
  contribution: Contribution,
  onCompleted: (city: string, group: Pick<CitySubmission, 'stepIds' | 'items'>) => void,
) {
  const plans = new Map<string, StationWorkspacePlan>();
  for (const step of steps) {
    if (step.type !== 'station') continue;
    const { draft } = step;
    plans.set(draft.localId, await gateway.planRename(draft));
  }
  const groups = buildWorkspaceSubmission(steps, plans);
  // Finish each city's ordered changes together. Stop at the first failed city
  // and retain the unsent steps so a retry does not repeat earlier cities.
  for (const [city, group] of groups) {
    if (group.items.length) {
      try {
        await gateway.submitCity(city, group, contribution);
      } catch (error) {
        throw Error(`${city} · ${error instanceof Error ? error.message : '提交失败。'}`);
      }
    }
    onCompleted(city, group);
  }
}
