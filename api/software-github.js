import { softwareGithubRequest } from '../server/software-github.js';
export default {fetch: request=>softwareGithubRequest(request,{direct:false})};
