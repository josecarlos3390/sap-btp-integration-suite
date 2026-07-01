import com.sap.gateway.ip.core.customdev.util.Message
import groovy.json.JsonOutput

def Message processData(Message message) {
    def docEntry = message.getProperty("propDocEntry")
    def objType = message.getProperty("propObjType")
    def retries = message.getProperty("propJMSRetries")
    def exception = message.getProperty("CamelExceptionCaught")
    def errorMsg = exception != null ? exception.getMessage() : "Error desconocido"

    message.setProperty("propErrorMsg", errorMsg)

    def entry = [
        docEntry : docEntry,
        objType  : objType,
        resultado: "SUCCESS",
        error    : errorMsg,
        retries  : retries,
        payloadEnviado: message.getProperty("propPayloadEnviado"),
        timestamp: new Date().format("yyyy-MM-dd'T'HH:mm:ss")
    ]

    message.setBody(JsonOutput.toJson(entry))
    return message
}