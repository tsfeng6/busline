import type { WorkspaceGateway } from '../features/editor/submitWorkspace';
import type { StationWorkspacePlan } from '../features/editor/workspaceSubmission';
import { routeEditRequest, submitRouteEdit } from '../utils/routeEditClient';

export const routeEditorGateway: WorkspaceGateway = {
  planRename(draft) {
    const completedCities = draft.completedCities ?? [];
    const cities = draft.cities.filter(city => !completedCities.includes(city.city));
    return routeEditRequest<StationWorkspacePlan>('/station-rename/workspace', {
      method: 'POST', body: { ...draft.station, newName: draft.newName, cities, completedCities },
    });
  },
  async submitCity(city, group, contribution) {
    await submitRouteEdit(city, 'mixed', group.items, contribution, undefined, undefined, group.photos);
  },
};
