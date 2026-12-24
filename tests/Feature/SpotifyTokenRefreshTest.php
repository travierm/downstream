<?php

namespace Tests\Feature;

use App\Models\UserSpotifyToken;
use App\Services\Spotify\UserSpotifyAPI;
use App\Services\Spotify\UserSpotifySession;
use App\Services\SpotifyAPI;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Mockery;
use SpotifyWebAPI\Request;
use SpotifyWebAPI\SpotifyWebAPIAuthException;
use SpotifyWebAPI\SpotifyWebAPIException;
use Tests\CreatesApplication;

class SpotifyTokenRefreshTest extends TestCase
{
    use CreatesApplication;

    private UserSpotifyToken $token;

    protected function setUp(): void
    {
        parent::setUp();
        config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
        DB::purge('sqlite');
        Schema::create('user_spotify_tokens', function (Blueprint $table) {
            $table->id();
            $table->integer('user_id');
            $table->text('access_token');
            $table->text('refresh_token');
            $table->timestamps();
        });
        $this->token = new UserSpotifyToken;
        $this->token->user_id = 1;
        $this->token->access_token = 'old-access';
        $this->token->refresh_token = 'old-refresh';
        $this->token->save();
    }

    public static function expiredMessages(): array
    {
        return [
            'current wording' => ['Missing/invalid/expired access token'],
            'previous wording' => ['The access token expired'],
            'unknown wording' => ['Something else'],
        ];
    }

    /** @dataProvider expiredMessages */
    public function test_any_401_refreshes_saves_and_retries(string $message): void
    {
        $request = $this->request();
        $this->expectCall($request, 'old-access')->andThrow(new SpotifyWebAPIException($message, 401));
        $this->expectCall($request, 'new-access')->andReturn(['body' => (object) ['id' => 'me']]);
        $this->expectRefresh($request)->andReturn(['body' => (object) [
            'access_token' => 'new-access', 'refresh_token' => 'new-refresh', 'expires_in' => 3600,
        ]]);

        $this->assertSame('me', $this->api($request)->me()->id);
        $this->token->refresh();
        $this->assertSame('new-access', $this->token->access_token);
        $this->assertSame('new-refresh', $this->token->refresh_token);
    }

    public function test_second_401_stops_after_one_refresh(): void
    {
        $request = $this->request();
        $request->shouldReceive('api')->twice()->andThrow(new SpotifyWebAPIException('The access token expired', 401));
        $this->expectRefresh($request)->andReturn(['body' => (object) ['access_token' => 'new-access', 'expires_in' => 3600]]);

        $this->expectException(SpotifyWebAPIException::class);
        $this->api($request)->me();
    }

    public function test_rejected_refresh_token_is_reported_and_keeps_stored_token(): void
    {
        $request = $this->request();
        $this->expectCall($request, 'old-access')->andThrow(new SpotifyWebAPIException('expired', 401));
        $this->expectRefresh($request)->andThrow(new SpotifyWebAPIAuthException('Refresh token revoked', 400));

        try {
            $this->api($request)->me();
            $this->fail('Expected the refresh error');
        } catch (SpotifyWebAPIAuthException $e) {
            $this->assertSame('Refresh token revoked', $e->getMessage());
        }
        $this->assertSame('old-refresh', $this->token->fresh()->refresh_token);
    }

    public function test_other_errors_do_not_refresh(): void
    {
        $request = $this->request();
        $this->expectCall($request, 'old-access')->andThrow(new SpotifyWebAPIException('Forbidden', 403));
        $request->shouldNotReceive('account');

        $this->expectExceptionCode(403);
        $this->api($request)->me();
    }

    public function test_user_tokens_use_the_refreshing_client(): void
    {
        $this->assertInstanceOf(UserSpotifyAPI::class, SpotifyAPI::getInstanceWithToken($this->token));
    }

    private function request(): Mockery\MockInterface
    {
        $request = Mockery::mock(Request::class);
        $request->shouldReceive('setOptions');

        return $request;
    }

    private function api(Request $request): UserSpotifyAPI
    {
        return new UserSpotifyAPI([], new UserSpotifySession($this->token, $request), $request);
    }

    private function expectCall(Mockery\MockInterface $request, string $accessToken): Mockery\CompositeExpectation
    {
        return $request->shouldReceive('api')->once()
            ->with('GET', '/v1/me', [], ['Authorization' => 'Bearer '.$accessToken]);
    }

    private function expectRefresh(Mockery\MockInterface $request): Mockery\CompositeExpectation
    {
        return $request->shouldReceive('account')->once()
            ->with('POST', '/api/token', Mockery::on(fn ($p) => $p['refresh_token'] === 'old-refresh'), Mockery::any());
    }
}
