import com.sap.gateway.ip.core.customdev.util.Message
import groovy.json.JsonOutput

def Message processData(Message message) {
    // Propagar headers de control desde exchange properties o headers
    def counterKey = message.getProperty("propRetryCounterKey")
    if (counterKey == null) counterKey = message.getHeader("X-Retry-Counter-Key", String.class)
    def retries = message.getProperty("propJMSRetries")
    if (retries == null) retries = message.getHeader("X-Retry-Count", String.class)
    def shouldStop = message.getProperty("propShouldStopRetrying")
    if (shouldStop == null) shouldStop = message.getHeader("X-Stop-Retrying", String.class)
    def originalPayload = message.getProperty("propOriginalPayload")
    if (originalPayload == null) originalPayload = message.getHeader("X-Original-Payload", String.class)

    message.setHeader("X-Retry-Counter-Key", counterKey)
    message.setHeader("X-Retry-Count", retries)
    message.setHeader("X-Stop-Retrying", shouldStop)
    message.setHeader("X-Original-Payload", originalPayload)

    def docEntry = message.getProperty("propDocEntry")
    def objType = message.getProperty("propObjType")
    def exception = message.getProperty("CamelExceptionCaught")
    def errorMsg = exception != null ? exception.getMessage() : "Error desconocido"
    message.setProperty("propErrorMsg", errorMsg)

    def entry = [
        docEntry : docEntry,
        objType  : objType,
        resultado: "ERROR",
        error    : errorMsg,
        retries  : retries,
        payloadEnviado: message.getProperty("propPayloadEnviado"),
        timestamp: new Date().format("yyyy-MM-dd'T'HH:mm:ss")
    ]
    message.setBody(JsonOutput.toJson(entry))
    return message
}
