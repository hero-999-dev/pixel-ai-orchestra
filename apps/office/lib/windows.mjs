// These windows show, approve or revise the job on screen. They belong to the
// job they were opened for and never outlive it or move on to another one.
const JOB_WINDOWS = new Set(['delivery', 'details', 'plan', 'resume', 'revision'])

export const bindWindow = (name, props, job) => ({
  name,
  props,
  ...(JOB_WINDOWS.has(name) && { job: job || 'none' }),
})

// A window opened on top of a job window, such as its confirmation, goes too.
export function liveWindows(stack, job) {
  const gone = stack.findIndex((w) => w.job && w.job !== job)
  return gone < 0 ? stack : stack.slice(0, gone)
}
