import { activityId } from '../config/activity';

export { activityId } from '../config/activity';

const activityRoot = `/${activityId}`;

export const activityPaths = {
    login: `${activityRoot}/login`,
    dashboard: `${activityRoot}/dashboard`,
    branch: `${activityRoot}/branch`,
};
