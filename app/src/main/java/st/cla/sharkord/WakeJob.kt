package st.cla.sharkord

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Looks after the connections every quarter of an hour, which is as often as Android allows. The
 * service holds them, but some phones end it, and a connection can be dead without a word.
 */
class WakeJob : JobService() {
    private var work: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        core.startInBackground()
        core.hurry()
        LinkService.update(this, core.needsService)
        // Android lets the network through as long as this goes on
        work = core.scope.launch {
            delay(WORK)
            jobFinished(params, false)
        }

        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        work?.cancel()

        return false
    }

    companion object {
        private const val ID = 1
        private const val WORK = 45_000L

        fun plan(context: Context, isNeeded: Boolean) {
            val jobs = context.getSystemService(JobScheduler::class.java)

            when {
                !isNeeded -> jobs.cancel(ID)
                jobs.getPendingJob(ID) == null -> jobs.schedule(
                    JobInfo.Builder(ID, ComponentName(context, WakeJob::class.java))
                        .setPeriodic(JobInfo.getMinPeriodMillis())
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .setPersisted(true)
                        .build()
                )
            }
        }
    }
}
