import { currentActivityId } from './activity.js';

export const accountDomain = (id = currentActivityId()) => `${id.split('-')[0].toLowerCase()}321.com`;
export const accountEmail = (username, id = currentActivityId()) =>
    `${username.trim().toLowerCase()}@${accountDomain(id)}`;
