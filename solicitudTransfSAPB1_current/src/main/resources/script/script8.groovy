import com.sap.gateway.ip.core.customdev.util.Message
import com.sap.it.api.asdk.datastore.*
import com.sap.it.api.asdk.runtime.*

def Message processData(Message message) {
    def counterKey = message.getProperty("propRetryCounterKey")
    if (counterKey == null) counterKey = message.getHeader("X-Retry-Counter-Key", String.class)
    if (counterKey != null) {
        try {
            def store = new Factory(DataStoreService.class).getService()
            if (store != null) {
                store.delete('RetryCounterStore', counterKey.toString())
            }
        } catch (Exception ex) { /* ignore */ }
    }
    message.setProperty("propStopRetrying", "true")
    message.setHeader("X-Stop-Retrying", "true")
    message.setProperty("CamelExceptionHandled", true)
    message.setProperty("SAP_MarkMessageAsFailed", "false")
    return message
}
