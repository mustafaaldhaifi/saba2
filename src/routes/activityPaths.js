import { currentActivityId } from '../config/activity';

export { activityId } from '../config/activity';

export const activityPaths = {
    get login() { return `/${currentActivityId()}/login`; },
    get dashboard() { return `/${currentActivityId()}/dashboard`; },
    get branch() { return `/${currentActivityId()}/branch`; },
};
