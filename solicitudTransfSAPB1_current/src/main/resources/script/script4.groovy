import com.sap.gateway.ip.core.customdev.util.Message
import groovy.json.JsonSlurper
import groovy.json.JsonOutput

def Message processData(Message message) {
    def reader = message.getBody(Reader.class)
    def json = new JsonSlurper().parse(reader)

    def lines = json.StockTransferLines?.collect { line ->
        [
            itemCode     : line.ItemCode,
            description  : line.ItemDescription,
            quantity     : line.Quantity,
            fromWarehouse: line.FromWarehouseCode,
            toWarehouse  : line.WarehouseCode,
            unitPrice    : line.UnitPrice
        ]
    }

    def payload = [
        docEntry     : json.DocEntry,
        docNum       : json.DocNum,
        docDate      : json.DocDate,
        dueDate      : json.DueDate,
        fromWarehouse: json.FromWarehouse,
        toWarehouse  : json.ToWarehouse,
        comments     : json.JournalMemo,
        status       : json.DocumentStatus,
        lines        : lines
    ]

    def payloadJson = JsonOutput.toJson(payload)
    message.setProperty("propPayloadEnviado", payloadJson)
    message.setBody(payloadJson)
    message.setHeader("Content-Type", "application/json")
    return message
}