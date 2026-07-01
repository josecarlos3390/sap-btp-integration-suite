import com.sap.gateway.ip.core.customdev.util.Message
import com.sap.it.api.ITApiFactory
import com.sap.it.api.securestore.SecureStoreService
import com.sap.it.api.securestore.UserCredential
import groovy.json.JsonSlurper
import groovy.json.JsonOutput

def Message processData(Message message) {
    def reader = message.getBody(Reader.class)
    def json = new JsonSlurper().parse(reader)

    def propObjType = json.objType
    def propDocEntry = json.docEntry
    def propTransType = json.transType
    message.setProperty("propObjType", propObjType)
    message.setProperty("propDocEntry", propDocEntry)
    message.setProperty("propTransType", propTransType)

    int retries = 0
    String retriesSource = 'default'

    // Leer los headers como Object para evitar problemas de tipo (Integer vs String)
    def allHeaders = message.getHeaders()
    def jmsxRaw = allHeaders.get("JMSXDeliveryCount")
    def sapRetriesRaw = allHeaders.get("SAPJMSRetries")

    if (jmsxRaw != null) {
        try {
            retries = jmsxRaw.toString().toInteger() - 1
            retriesSource = 'JMSXDeliveryCount'
        } catch (Exception e) {
            log("WARN: JMSXDeliveryCount no parseable: ${jmsxRaw} (${jmsxRaw.getClass().getName()})")
        }
    }

    if (retriesSource == 'default' && sapRetriesRaw != null) {
        try {
            retries = sapRetriesRaw.toString().toInteger()
            retriesSource = 'SAPJMSRetries'
        } catch (Exception e) {
            log("WARN: SAPJMSRetries no parseable: ${sapRetriesRaw} (${sapRetriesRaw.getClass().getName()})")
        }
    }

    def counterKey = "${propDocEntry}_${propObjType}"
    def jmsCorrId = message.getHeader("JMSCorrelationID", String.class)
    if (jmsCorrId != null && !jmsCorrId.trim().isEmpty()) {
        counterKey = "${counterKey}_${jmsCorrId}"
    }

    def originalPayload = JsonOutput.toJson(json)
    boolean stopRetrying = retries >= 1

    message.setProperty("propRetryCounterKey", counterKey)
    message.setProperty("propOriginalPayload", originalPayload)
    message.setProperty("propJMSRetries", retries.toString())
    message.setProperty("propShouldStopRetrying", stopRetrying.toString())

    // Headers de control para propagar al Exception Subprocess durante reintentos
    message.setHeader("X-Retry-Counter-Key", counterKey)
    message.setHeader("X-Retry-Count", retries.toString())
    message.setHeader("X-Stop-Retrying", stopRetrying.toString())
    message.setHeader("X-Original-Payload", originalPayload)
    message.setHeader("X-Debug-Retries-Source", retriesSource)
    message.setHeader("X-Debug-Retries-Value", retries.toString())

    // Login payload
    def securestore = ITApiFactory.getApi(SecureStoreService.class, null)
    UserCredential cred = securestore.getUserCredential("SL_Credentials")
    def loginBody = [
        CompanyDB: "LAFAR_PRD",
        UserName : cred.getUsername(),
        Password : new String(cred.getPassword())
    ]
    message.setBody(JsonOutput.toJson(loginBody))
    message.setHeader("Content-Type", "application/json")
    message.setHeader("x-api-key", "HoN3390")
    return message
}
