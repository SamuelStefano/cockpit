import { createContext, useContext } from 'react';
import type { PlannerTask } from '../../shared/planner';
import { taskPrState, type PlannerPrStates } from '../../shared/planner-prs';

export const PrStatesContext = createContext<PlannerPrStates>({});

export const useTaskPrState = (task: PlannerTask) => taskPrState(task, useContext(PrStatesContext));
