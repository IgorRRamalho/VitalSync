package org.vitalsync.companion;

import android.app.Activity;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.health.connect.*;
import android.health.connect.datatypes.HeartRateRecord;
import android.health.connect.datatypes.OxygenSaturationRecord;
import android.health.connect.datatypes.StepsRecord;
import android.health.connect.datatypes.Record;
import android.os.Bundle;
import android.os.OutcomeReceiver;
import android.text.InputType;
import android.view.WindowInsets;
import android.widget.*;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HEART = "android.permission.health.READ_HEART_RATE";
    private static final String OXYGEN = "android.permission.health.READ_OXYGEN_SATURATION";
    private static final String STEPS = "android.permission.health.READ_STEPS";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private LinearLayout column;
    private EditText host, device, token;
    private TextView status;
    private Button sync;
    private final int lime = Color.rgb(219,250,71);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.rgb(9,9,10));
        scroll.setOnApplyWindowInsetsListener((v,insets)->{
            var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
            int pad = Math.round(24 * getResources().getDisplayMetrics().density);
            v.setPadding(pad, pad + bars.top, pad, pad + bars.bottom);
            return insets;
        });
        column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(column);
        setContentView(scroll);
        text("VitalSync", 34, lime);
        text("Health Connect", 22, Color.WHITE);
        text("Envie frequência e SpO₂ da última hora e o total de passos de hoje. Somente os dados autorizados são enviados para o servidor indicado quando você solicita. A chave fica em memória.",16,Color.LTGRAY);
        if ("android.intent.action.VIEW_PERMISSION_USAGE".equals(getIntent().getAction())) {
            text("Você pode revogar as permissões em Health Connect. Para excluir dados enviados, procure quem administra o servidor.",16,Color.WHITE);
            return;
        }
        host = field("Servidor HTTPS", "https://", InputType.TYPE_TEXT_VARIATION_URI);
        device = field("ID do dispositivo", "android-01", InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        token = field("Chave de envio", "", InputType.TYPE_TEXT_VARIATION_PASSWORD);
        token.setSaveEnabled(false);
        sync = new Button(this);
        sync.setText("Autorizar e enviar");
        sync.setBackgroundTintList(android.content.res.ColorStateList.valueOf(lime));
        sync.setTextColor(Color.BLACK);
        sync.setOnClickListener(v -> {
            if (allowed(HEART) && allowed(OXYGEN) && allowed(STEPS)) upload();
            else requestPermissions(new String[]{HEART,OXYGEN,STEPS}, 1);
        });
        column.addView(sync);
        status = text("Use um identificador sem dados pessoais.",15,Color.LTGRAY);
    }

    private TextView text(String value,int size,int color) {
        TextView label = new TextView(this);
        label.setText(value);
        label.setTextSize(size);
        label.setTextColor(color);
        label.setPadding(0,22,0,16);
        column.addView(label);
        return label;
    }

    private EditText field(String label,String value,int flags) {
        text(label,14,Color.LTGRAY);
        EditText input = new EditText(this);
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | flags);
        input.setText(value);
        column.addView(input);
        return input;
    }

    private boolean allowed(String key) {
        return checkSelfPermission(key) == PackageManager.PERMISSION_GRANTED;
    }

    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] values) {
        super.onRequestPermissionsResult(code,permissions,values);
        if (code==1 && values.length>0) upload();
    }

    private static final class Result<T> extends CompletableFuture<T>
            implements OutcomeReceiver<T,HealthConnectException> {
        public void onResult(T result) { complete(result); }
        public void onError(HealthConnectException e) { completeExceptionally(e); }
    }

    private static <T extends Record> List<T> read(HealthConnectManager manager,Class<T> type,
            TimeRangeFilter range) throws Exception {
        List<T> records = new ArrayList<>();
        long page = -1;
        do {
            var query = new ReadRecordsRequestUsingFilters.Builder<>(type).setTimeRangeFilter(range);
            if (page != -1) query.setPageToken(page);
            var result = new Result<ReadRecordsResponse<T>>();
            manager.readRecords(query.build(),Runnable::run,result);
            var response = result.get(30,TimeUnit.SECONDS);
            records.addAll(response.getRecords());
            page = response.getNextPageToken();
        } while (page != -1);
        return records;
    }

    private JSONObject sample(String id,Instant time) throws Exception {
        return new JSONObject().put("device_id",id).put("timestamp",time.toString())
                .put("protocol","health-connect");
    }

    private List<JSONObject> collect(String id) throws Exception {
        var manager = getSystemService(HealthConnectManager.class);
        Instant end = Instant.now(), start = end.minusSeconds(3600);
        var range = new TimeInstantRangeFilter.Builder().setStartTime(start).setEndTime(end).build();
        List<JSONObject> rows = new ArrayList<>();
        if (allowed(HEART)) {
            for (var record:read(manager,HeartRateRecord.class,range)) {
                for (var point:record.getSamples()) {
                    long bpm = point.getBeatsPerMinute();
                    if (bpm>0 && bpm<=300 && !point.getTime().isBefore(start) && point.getTime().isBefore(end))
                        rows.add(sample(id,point.getTime()).put("hr_bpm",bpm));
                }
            }
        }
        if (allowed(OXYGEN)) {
            for (var point:read(manager,OxygenSaturationRecord.class,range)) {
                double pct = point.getPercentage().getValue();
                if (pct>0 && pct<=100) rows.add(sample(id,point.getTime()).put("spo2",pct));
            }
        }
        if (allowed(STEPS)) {
            Instant midnight = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant();
            var day = new TimeInstantRangeFilter.Builder().setStartTime(midnight).setEndTime(end).build();
            var query = new AggregateRecordsRequest.Builder<Long>(day)
                    .addAggregationType(StepsRecord.STEPS_COUNT_TOTAL).build();
            var result = new Result<AggregateRecordsResponse<Long>>();
            manager.aggregate(query,Runnable::run,result);
            Long total = result.get(30,TimeUnit.SECONDS).get(StepsRecord.STEPS_COUNT_TOTAL);
            if (total != null) rows.add(sample(id,end).put("steps", total));
        }
        rows.sort(Comparator.comparing(r->Instant.parse(r.optString("timestamp"))));
        return rows;
    }

    private int post(URI url,String key,List<JSONObject> rows) throws Exception {
        var conn = (HttpsURLConnection)url.toURL().openConnection();
        try {
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("Authorization","Bearer "+key);
            var body = new JSONObject().put("records",new JSONArray(rows)).toString();
            try (var stream=conn.getOutputStream()) { stream.write(body.getBytes(StandardCharsets.UTF_8)); }
            if (conn.getResponseCode()!=200) throw new IOException();
            try (var stream=conn.getInputStream()) {
                return new JSONObject(new String(stream.readAllBytes(),StandardCharsets.UTF_8)).getInt("inserted");
            }
        } finally { conn.disconnect(); }
    }

    private void upload() {
        String address=host.getText().toString().trim(), id=device.getText().toString().trim();
        String key=token.getText().toString().trim();
        if (!allowed(HEART) && !allowed(OXYGEN) && !allowed(STEPS)) {
            status.setText("Conceda uma permissão de leitura no Health Connect.");
            return;
        }
        URI url;
        try {
            url=URI.create(address.replaceAll("/+$","")+"/api/v1/telemetry/batch");
            if (!"https".equals(url.getScheme()) || url.getHost()==null || url.getUserInfo()!=null
                    || url.getQuery()!=null || url.getFragment()!=null || key.isBlank()
                    || !id.matches("[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}")) throw new IllegalArgumentException();
        } catch (IllegalArgumentException e) {
            status.setText("Confira o endereço HTTPS, o ID e a chave.");
            return;
        }
        sync.setEnabled(false);
        status.setText("Sincronizando…");
        worker.execute(()->{
            try {
                var rows = collect(id);
                int saved=0;
                for (int i=0;i<rows.size();i+=500) {
                    saved+=post(url,key,rows.subList(i,Math.min(rows.size(),i+500)));
                }
                String result = rows.isEmpty()?"Sem amostras disponíveis.":rows.size()+" leituras enviadas · "+saved+" novas";
                runOnUiThread(()->status.setText(result));
            } catch (Exception e) {
                runOnUiThread(()->status.setText("Envio interrompido. Confira permissões, servidor e chave. Você pode repetir o envio."));
            } finally { runOnUiThread(()->sync.setEnabled(true)); }
        });
    }

    @Override protected void onDestroy() { worker.shutdownNow(); super.onDestroy(); }
}
