import { softwareGithubRequest } from '../server/software-github.js';
export default async function handler(request) {
  return softwareGithubRequest(request,{direct:false});
}
