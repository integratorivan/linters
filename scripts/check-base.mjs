export function checkBase(argument, env = process.env) {
  if (argument) return argument;
  if (env.CI_MERGE_REQUEST_DIFF_BASE_SHA) return env.CI_MERGE_REQUEST_DIFF_BASE_SHA;
  if (env.CI_COMMIT_BEFORE_SHA && !/^0+$/.test(env.CI_COMMIT_BEFORE_SHA))
    return env.CI_COMMIT_BEFORE_SHA;
  return env.CI ? 'HEAD^' : 'HEAD';
}
