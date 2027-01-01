import { BUS_CATEGORIES, STOP_MODES } from '../../utils/routeTags';
import { useMemo, useReducer, type Dispatch, type SetStateAction } from 'react';
import type { BusCategory, StopMode } from '../../utils/routeTags';

export interface EditorSubmitFormState {
  showSubmitModal: boolean;
  editorSubmitting: boolean;
  editorSubmitNotice: string;
  submitCity: string;
  submitLineName: string;
  submitLineNote: string;
  submitDirectionNote: string;
  submitBusCategory: BusCategory | '';
  submitStopMode: StopMode | '';
  submitDataSourceText: string;
  submitDataSourceImages: string[];
}

const initialSubmitFormState: EditorSubmitFormState = {
  showSubmitModal: false,
  editorSubmitting: false,
  editorSubmitNotice: '',
  submitCity: '',
  submitLineName: '',
  submitLineNote: '',
  submitDirectionNote: '',
  submitBusCategory: BUS_CATEGORIES[0],
  submitStopMode: STOP_MODES[0],
  submitDataSourceText: '',
  submitDataSourceImages: [],
};

type SubmitFormAction = {
  [K in keyof EditorSubmitFormState]: {
    type: 'set';
    key: K;
    value: SetStateAction<EditorSubmitFormState[K]>;
  };
}[keyof EditorSubmitFormState];

function submitFormReducer(state: EditorSubmitFormState, action: SubmitFormAction): EditorSubmitFormState {
  const prev = state[action.key];
  const next = typeof action.value === 'function'
    ? (action.value as (p: typeof prev) => typeof prev)(prev)
    : action.value;
  if (Object.is(prev, next)) return state;
  return { ...state, [action.key]: next };
}

function makeSetter<K extends keyof EditorSubmitFormState>(
  dispatch: Dispatch<SubmitFormAction>,
  key: K,
): Dispatch<SetStateAction<EditorSubmitFormState[K]>> {
  return value => dispatch({ type: 'set', key, value } as SubmitFormAction);
}

export function useEditorSubmitForm() {
  const [state, dispatch] = useReducer(submitFormReducer, initialSubmitFormState);
  const setters = useMemo(() => ({
    setShowSubmitModal: makeSetter(dispatch, 'showSubmitModal'),
    setEditorSubmitting: makeSetter(dispatch, 'editorSubmitting'),
    setEditorSubmitNotice: makeSetter(dispatch, 'editorSubmitNotice'),
    setSubmitCity: makeSetter(dispatch, 'submitCity'),
    setSubmitLineName: makeSetter(dispatch, 'submitLineName'),
    setSubmitDirectionNote: makeSetter(dispatch, 'submitDirectionNote'),
    setSubmitLineNote: makeSetter(dispatch, 'submitLineNote'),
    setSubmitBusCategory: makeSetter(dispatch, 'submitBusCategory'),
    setSubmitStopMode: makeSetter(dispatch, 'submitStopMode'),
    setSubmitDataSourceText: makeSetter(dispatch, 'submitDataSourceText'),
    setSubmitDataSourceImages: makeSetter(dispatch, 'submitDataSourceImages'),
  }), []);

  return {
    ...state,
    ...setters,
  };
}
